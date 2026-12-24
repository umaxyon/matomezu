package desktop

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"strings"
)

// hookCommand は、hooks.json に書く matomezu の行の頭（後ろにフックの名前が付く。自分の行はこれで見分けるので、変えない）
const hookCommand = "matomezu grok desktop hook "

// hookLines は、matomezu が受けるアプリのフックと、それを渡すコマンドの引数
var hookLines = []struct{ event, arg string }{
	{"sessionStart", "session-start"},
	{"beforeSubmitPrompt", "prompt"},
	{"preToolUse", "pre-tool"},
	{"postToolUse", "post-tool"},
	{"preCompact", "pre-compact"},
	{"stop", "stop"},
}

// HooksFile は、アプリが読む利用者のフックのファイル（利用者やほかの道具の行もある）
type HooksFile struct{ Path string }

// UserHooks は、利用者のホームフォルダ home のフックのファイル
func UserHooks(home string) HooksFile {
	return HooksFile{filepath.Join(home, ".cursor", "hooks.json")}
}

// Add は、matomezu の行を、この matomezu が配る形で書き、変えたかを返す（ほかの行はそのまま。読めない中身なら触らずに失敗する）
func (f HooksFile) Add() (bool, error) { return f.change(true) }

// Remove は、matomezu の行だけを消し、変えたかを返す（読めない中身なら触らずに失敗する）
func (f HooksFile) Remove() (bool, error) { return f.change(false) }

// Installed は、matomezu の行がどれか書いてあるか（読めなければ偽）
func (f HooksFile) Installed() bool {
	_, hooks, err := f.read()
	if err != nil {
		return false
	}
	for _, v := range hooks {
		for _, line := range v.([]any) {
			if ownLine(line) {
				return true
			}
		}
	}
	return false
}

func ownLine(line any) bool {
	m, _ := line.(map[string]any)
	command, _ := m["command"].(string)
	return strings.HasPrefix(command, hookCommand)
}

func (f HooksFile) change(add bool) (bool, error) {
	settings, hooks, err := f.read()
	if err != nil {
		return false, err
	}
	next := map[string]any{}
	for event, v := range hooks {
		lines := v.([]any)
		kept := []any{}
		for _, line := range lines {
			if !ownLine(line) {
				kept = append(kept, line)
			}
		}
		// 自分の行だけだった所は消し、もとから空の所は残す
		if len(kept) > 0 || len(lines) == 0 {
			next[event] = kept
		}
	}
	if add {
		for _, l := range hookLines {
			lines, _ := next[l.event].([]any)
			next[l.event] = append(lines, map[string]any{"command": hookCommand + l.arg})
		}
	}
	if reflect.DeepEqual(next, hooks) {
		return false, nil
	}
	settings["hooks"] = next
	if settings["version"] == nil {
		settings["version"] = 1
	}
	return true, f.write(settings)
}

// read は、ファイルの全体と、フックの名前ごとの行の並びを読む（ファイルが無ければ空。知らない形なら失敗する）
func (f HooksFile) read() (settings, hooks map[string]any, err error) {
	data, err := os.ReadFile(f.Path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, nil, err
	}
	settings = map[string]any{}
	if len(bytes.TrimSpace(data)) > 0 {
		// 大きな数を崩さないよう、数は書かれたとおりに持つ
		dec := json.NewDecoder(bytes.NewReader(data))
		dec.UseNumber()
		if err := dec.Decode(&settings); err != nil {
			return nil, nil, err
		}
		if _, err := dec.Token(); !errors.Is(err, io.EOF) {
			return nil, nil, errors.New("there is something after the JSON object")
		}
		if settings == nil {
			return nil, nil, errors.New("it is not an object")
		}
	}
	if settings["hooks"] == nil {
		return settings, map[string]any{}, nil
	}
	hooks, ok := settings["hooks"].(map[string]any)
	if !ok {
		return nil, nil, errors.New("hooks is not an object")
	}
	for event, v := range hooks {
		if _, ok := v.([]any); !ok {
			return nil, nil, fmt.Errorf("hooks.%s is not a list", event)
		}
	}
	return settings, hooks, nil
}

// write は、別の名前で書いてから置き換える（リンクなら、指す先を置き換える）
func (f HooksFile) write(settings map[string]any) error {
	var out bytes.Buffer
	enc := json.NewEncoder(&out)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(settings); err != nil {
		return err
	}
	path, mode := f.Path, os.FileMode(0o600)
	if real, err := filepath.EvalSymlinks(path); err == nil {
		path = real
		if info, err := os.Stat(path); err == nil {
			mode = info.Mode().Perm()
		}
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".hooks-*.json")
	if err != nil {
		return err
	}
	defer func() { _ = os.Remove(tmp.Name()) }()
	_, err = tmp.Write(out.Bytes())
	if err = errors.Join(err, tmp.Chmod(mode), tmp.Close()); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}
