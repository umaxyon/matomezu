package program

import (
	"bytes"
	"encoding/json"
	"encoding/json/jsontext"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"
	"strings"

	"github.com/gofrs/flock"
	"github.com/umaxyon/matomezu/clients/agentio"
)

// Muse の許可ファイルは公開の仕様ではない。保存時の排他と reason の保持を確かめた版だけで足す。
const (
	approvalVersion = "Muse Code 1.5.5 (1.5.5-R11585.1)"
	sendTool        = "mcp__plugin_matomezu_matomezu__send_message"
	allowAsk        = "Allow Muse Code to send messages through matomezu without asking you to confirm the recipient or message each time? This also applies to future sessions and adds a send_message rule to %s. [y/N] "
	AllowManually   = `If Muse Code asks before sending a message, review the recipient and message. Choose "Always allow this MCP tool" only if you want to skip these checks for future sends.`
)

// approvalOn は、場所・保存時の排他・reason の保持を実物で確かめた OS と CPU。
var approvalOn = []string{"linux/amd64", "darwin/arm64", "windows/amd64"}

// ApprovalPath は、Muse の許可ファイルの場所。確かめていない環境では空。
func ApprovalPath() string { return approvalPath(runtime.GOOS, runtime.GOARCH, os.Getenv) }

// Muse はどの OS でも .config の下に置く。os.UserConfigDir は macOS と Windows で別の場所を返すので使わない。
func approvalPath(goos, goarch string, getenv func(string) string) string {
	if !slices.Contains(approvalOn, goos+"/"+goarch) {
		return ""
	}
	dir := getenv("XDG_CONFIG_HOME")
	if dir == "" {
		home := getenv("HOME")
		if home == "" && goos == "windows" {
			home = getenv("USERPROFILE")
		}
		dir = filepath.Join(home, ".config")
	}
	if !filepath.IsAbs(dir) {
		return ""
	}
	return filepath.Join(dir, "muse", "approval-policy.json")
}

// CanAllow は、同名で別の MCP サーバーを持つプラグインに許可を足さないため、Muse が読み取った起動コマンドも照合する。
func CanAllow(version, inspect []byte) bool {
	var info struct {
		Valid  bool
		Plugin struct {
			ID           string
			Capabilities struct {
				Servers []struct {
					ID, Transport string
					Command       []string
				} `json:"mcp_servers"`
			}
		}
	}
	if strings.TrimSpace(string(version)) != approvalVersion || !jsontext.Value(inspect).IsValid() || json.Unmarshal(inspect, &info) != nil || !info.Valid || info.Plugin.ID != "matomezu" {
		return false
	}
	servers := info.Plugin.Capabilities.Servers
	return len(servers) == 1 && servers[0].ID == "matomezu" && servers[0].Transport == "stdio" && slices.Equal(servers[0].Command, []string{"matomezu", "muse", "mcp"})
}

// Muse 自身が保存する許可は reason が null。利用者が直した項目も残すため、消すときは項目全体を照合する。
var sendGrant = map[string]any{
	"effect": "allow", "durability": "local_persistent",
	"rule":   map[string]any{"kind": "tool_action", "tool_name": sendTool},
	"reason": "Added by matomezu plugin install muse",
}

func readPolicy(path string) (map[string]any, []any, error) {
	st, err := os.Lstat(path)
	if errors.Is(err, os.ErrNotExist) {
		return map[string]any{"schema_version": 2}, []any{}, nil
	}
	if err != nil {
		return nil, nil, err
	}
	if !st.Mode().IsRegular() {
		return nil, nil, errors.New("expected a regular Muse Code approval file")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, nil, err
	}
	// 項目名の重複や壊れた文字を、書き戻すときに失わない。
	var doc map[string]any
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	if !jsontext.Value(data).IsValid() || dec.Decode(&doc) != nil || doc["schema_version"] != json.Number("2") || len(doc) != 2 {
		return nil, nil, errors.New("unrecognized Muse Code approval policy")
	}
	rules, ok := doc["rules"].([]any)
	if !ok {
		return nil, nil, errors.New("expected a list of Muse Code approval rules")
	}
	return doc, rules, nil
}

type sendState int

const (
	absent sendState = iota
	allowed
	blocked
	changed
)

const reviewPolicy = "Existing Muse Code approval rules were left unchanged. Review them before sending messages."

// sendStatus は、既存の禁止や範囲の分からない規則があれば追加を見送る。
func sendStatus(rules []any) sendState {
	state := absent
	for _, entry := range rules {
		r, _ := entry.(map[string]any)
		rule, _ := r["rule"].(map[string]any)
		tool, _ := rule["tool_name"].(string)
		if rule["kind"] != "tool_action" || len(rule) != 2 || tool == "" || strings.ContainsAny(tool, "*?") {
			return blocked
		}
		if r["durability"] != "local_persistent" || (r["effect"] != "allow" && r["effect"] != "deny") {
			return blocked
		}
		if tool == sendTool {
			if r["effect"] != "allow" {
				return blocked
			}
			state = allowed
		}
	}
	return state
}

func AllowSend(path string, ask func(string) bool) (string, error) {
	_, rules, err := readPolicy(path)
	if err != nil {
		return AllowManually, err
	}
	switch sendStatus(rules) {
	case blocked:
		return reviewPolicy, nil
	case allowed:
		return "", nil
	}
	if !ask(fmt.Sprintf(allowAsk, path)) {
		return AllowManually, nil
	}
	state, err := changeGrant(path, true)
	if err != nil {
		return AllowManually, err
	}
	switch state {
	case blocked:
		return reviewPolicy, nil
	case allowed:
		return "", nil
	}
	return "Muse Code can now send messages through matomezu without asking in new sessions.", nil
}

func RemoveSend(path string) (bool, error) {
	_, rules, err := readPolicy(path)
	if err != nil || !slices.ContainsFunc(rules, ownGrant) {
		return false, err
	}
	state, err := changeGrant(path, false)
	return state == changed, err
}

func ownGrant(r any) bool { return reflect.DeepEqual(r, sendGrant) }

// 質問中はロックしない。Muse が保存に使うのと同じファイルを排他してから読み直す。
func changeGrant(path string, add bool) (sendState, error) {
	if add {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			return absent, err
		}
	}
	lockPath := filepath.Join(filepath.Dir(path), "approval-policy.lock")
	if st, err := os.Lstat(lockPath); err == nil && !st.Mode().IsRegular() {
		return absent, errors.New("expected a regular Muse Code approval lock")
	}
	lock := flock.New(lockPath)
	ok, err := lock.TryLock()
	if err != nil {
		return absent, err
	}
	if !ok {
		return absent, errors.New("Muse Code approval settings are busy")
	}
	defer lock.Unlock()
	doc, rules, err := readPolicy(path)
	if err != nil {
		return absent, err
	}
	if add {
		if state := sendStatus(rules); state != absent {
			return state, nil
		}
		rules = append(rules, sendGrant)
	} else {
		n := len(rules)
		rules = slices.DeleteFunc(rules, ownGrant)
		if n == len(rules) {
			return absent, nil
		}
	}
	doc["rules"] = rules
	if err := agentio.WriteJSONObject(path, doc, ".approval-*.tmp"); err != nil {
		return absent, err
	}
	return changed, nil
}
