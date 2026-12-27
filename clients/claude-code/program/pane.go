package program

import (
	"encoding/json"
	"io"
	"net/url"
	"slices"
	"strings"
)

// PanePrefix は、Claude Code のデスクトップアプリの、会話の中のブラウザ（内蔵ブラウザ）のツールの名前の前置き（hooks.json の matcher と同じ）
const PanePrefix = "mcp__Claude_Browser__"

// InterruptName は、利用者がターンを止めたフックの名前（hook_event_name）
const InterruptName = "Interrupt"

// paneBatch は、ほかの内蔵ブラウザのツールを順に使うツール
const paneBatch = "browser_batch"

// paneOpeners は、番地 url を開くツール
var paneOpeners = []string{"navigate", "preview_start"}

// paneOutside は、窓の中身を、画面を通さずに扱えないツール（利用者と同じに押す・打つ物と、見るだけの物）。
// ここに無いツール（JavaScript を動かす物・通信を読む物・あとから増えた物）は、タブの鍵を取り出せるかもしれないと見る
var paneOutside = append([]string{
	"computer", "find", "form_input", "get_page_text", "preview_list", "preview_logs", "preview_stop", "read_console_messages",
	"read_page", "request_access", "resize_window", "tabs_close", "tabs_context", "tabs_create", "tabs_select",
}, paneOpeners...)

// paneLooks は、窓に字を入れないツール（見るだけの物と、番地やタブを動かすだけの物）
var paneLooks = append([]string{
	"find", "get_page_text", "preview_list", "preview_logs", "preview_stop", "read_console_messages",
	"read_page", "request_access", "resize_window", "tabs_close", "tabs_context", "tabs_create", "tabs_select",
}, paneOpeners...)

// paneLookActions は、computer の操作のうち、窓に字を入れない物
var paneLookActions = []string{"screenshot", "zoom", "wait", "scroll", "scroll_to", "hover"}

const (
	// paneSlowSeconds は、ページを開くか、中でプログラムを動かす操作に掛かる長さの見積もり
	paneSlowSeconds = 30
	// paneStepSeconds は、ほかの 1 つの操作に掛かる長さの見積もり
	paneStepSeconds = 10
	// paneWaitMax は、待つ操作が待つ長さの上限
	paneWaitMax = 30
)

// PaneUse は、内蔵ブラウザのツールの 1 回の使用
type PaneUse struct {
	Touches bool // 窓の中身を扱えるツールか（分からないツールも）
	Opens   int  // 開く matomezu の番地の数
	Types   bool // 窓に字を入れうるツールか（分からないツールも）
	Seconds int  // 掛かる長さの見積もり（秒）
	mark    func(marks []string) json.RawMessage
}

// Marked は、開く matomezu の番地に印 marks（Opens の数）を足した、ツールに渡す入力
func (u PaneUse) Marked(marks []string) json.RawMessage { return u.mark(marks) }

// PaneTool は、ツール full が内蔵ブラウザの物か
func PaneTool(full string) bool { return strings.HasPrefix(full, PanePrefix) }

// ReadPaneUse は、内蔵ブラウザのツール full に入力 input を渡す使用を読む。screen は常駐の画面の URL
func ReadPaneUse(full string, input json.RawMessage, screen string) PaneUse {
	name := strings.TrimPrefix(full, PanePrefix)
	if name != paneBatch {
		opened, runs, opens := "", false, slices.Contains(paneOpeners, name)
		if opens {
			opened, runs = screenAddress(input, screen), !opensPage(input)
		}
		u := PaneUse{Touches: runs || !slices.Contains(paneOutside, name), mark: func([]string) json.RawMessage { return input }}
		looks, wait := paneAction(name, input)
		u.Types = u.Touches || !looks
		if u.Seconds = paneStepSeconds + wait; u.Touches || opens {
			u.Seconds = paneSlowSeconds
		}
		if opened != "" {
			u.Opens = 1
			u.mark = func(marks []string) json.RawMessage {
				return withField(input, "url", strings.Replace(opened, "MARK", url.QueryEscape(marks[0]), 1))
			}
		}
		return u
	}
	var in struct {
		Actions []json.RawMessage `json:"actions"`
	}
	if json.Unmarshal(input, &in) != nil {
		return PaneUse{Touches: true, Types: true, Seconds: paneSlowSeconds, mark: func([]string) json.RawMessage { return input }}
	}
	all := PaneUse{}
	uses := make([]PaneUse, len(in.Actions))
	for i, raw := range in.Actions {
		var a struct {
			Name  string          `json:"name"`
			Input json.RawMessage `json:"input"`
		}
		if json.Unmarshal(raw, &a) != nil || strings.TrimPrefix(a.Name, PanePrefix) == paneBatch {
			uses[i] = PaneUse{Touches: true, Types: true, Seconds: paneSlowSeconds}
		} else {
			uses[i] = ReadPaneUse(a.Name, a.Input, screen)
		}
		all.Touches = all.Touches || uses[i].Touches
		all.Types = all.Types || uses[i].Types
		all.Seconds += uses[i].Seconds
		all.Opens += uses[i].Opens
	}
	all.mark = func(marks []string) json.RawMessage {
		out := slices.Clone(in.Actions)
		for i, u := range uses {
			if u.Opens > 0 {
				out[i] = withField(out[i], "input", u.mark(marks[:u.Opens]))
				marks = marks[u.Opens:]
			}
		}
		return withField(input, "actions", out)
	}
	return all
}

// paneAction は、ツール name の入力 input の操作が、窓に字を入れない物か（looks）と、待つ秒数（待つ操作でなければ 0）
func paneAction(name string, input json.RawMessage) (looks bool, wait int) {
	if name != "computer" {
		return slices.Contains(paneLooks, name), 0
	}
	var in struct {
		Action   string  `json:"action"`
		Duration float64 `json:"duration"`
	}
	if json.Unmarshal(input, &in) != nil {
		return false, 0
	}
	if in.Action == "wait" {
		wait = int(min(max(in.Duration, 0), paneWaitMax))
	}
	return slices.Contains(paneLookActions, in.Action), wait
}

// opensPage は、入力 input の url が、ページを開くだけの物か（javascript: のように、開いている文書の中で動くかもしれない物は false）
func opensPage(input json.RawMessage) bool {
	var in struct {
		URL string `json:"url"`
	}
	if json.Unmarshal(input, &in) != nil {
		return false
	}
	// ブラウザは、番地の頭の空白と、途中の改行とタブを読み飛ばす
	at := strings.ToLower(strings.Map(func(c rune) rune {
		if c <= ' ' {
			return -1
		}
		return c
	}, in.URL))
	scheme, rest, found := strings.Cut(at, ":")
	if !found || strings.ContainsAny(scheme, "/?#.") || strings.HasPrefix(scheme, "[") || at == "about:blank" {
		return true
	}
	// 「localhost:5300」のように、スキームでなくホストとポート
	if port, _, _ := strings.Cut(rest, "/"); scheme != "javascript" && port != "" && strings.Trim(port, "0123456789") == "" {
		return true
	}
	return (scheme == "http" || scheme == "https") && strings.HasPrefix(rest, "//")
}

// screenAddress は、入力 input の url が常駐の画面 screen を開く物なら、印の所を MARK とした番地（画面の場所はそのまま。ほかの番地なら空）。
// 同じマシンを指すどの名前（localhost・127.0.0.1・[::1]）で書いても、頭の http:// が無くても、画面と見る
func screenAddress(input json.RawMessage, screen string) string {
	var in struct {
		URL string `json:"url"`
	}
	own, err := url.Parse(screen)
	if json.Unmarshal(input, &in) != nil || in.URL == "" || err != nil {
		return ""
	}
	at := strings.TrimSpace(in.URL)
	if !strings.Contains(at, "://") {
		at = "http://" + at
	}
	u, err := url.Parse(at)
	if err != nil || u.Scheme != "http" || u.Port() != own.Port() || !slices.Contains([]string{"localhost", "127.0.0.1", "::1", own.Hostname()}, u.Hostname()) ||
		!slices.Contains([]string{"", "/", "/index.html", "/pane"}, u.Path) {
		return ""
	}
	place := u.Query()
	place.Del("mark")
	query := "mark=MARK"
	if len(place) > 0 {
		query += "&" + place.Encode()
	}
	return (&url.URL{Scheme: "http", Host: u.Host, Path: "/pane", RawQuery: query, Fragment: u.Fragment}).String()
}

// withField は、JSON のオブジェクト obj の項目 name を v にした物
func withField(obj json.RawMessage, name string, v any) json.RawMessage {
	fields := map[string]json.RawMessage{}
	_ = json.Unmarshal(obj, &fields)
	fields[name], _ = json.Marshal(v)
	b, _ := json.Marshal(fields)
	return b
}

// ChangeInput は、ツールを使う前のフックの、入力を input に替える答えを書く（使ってよいかは決めない）
func ChangeInput(out io.Writer, input json.RawMessage) {
	_ = json.NewEncoder(out).Encode(map[string]any{"hookSpecificOutput": map[string]any{"hookEventName": "PreToolUse", "updatedInput": input}})
}

// DenyTool は、ツールを使う前のフックの、使わせない答えを書く（reason はその訳。AI に見える）
func DenyTool(out io.Writer, reason string) {
	_ = json.NewEncoder(out).Encode(map[string]any{"hookSpecificOutput": map[string]any{
		"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": reason,
	}})
}
