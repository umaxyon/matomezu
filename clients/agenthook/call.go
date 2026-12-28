package agenthook

// 許可を求めたフックの、許可の問いの中身を作る所と、AI のプログラムへの答え

import (
	"bytes"
	"encoding/json"
	"io"
	"maps"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// AnswerPermission は、許可を求めたフック（PermissionRequest）の、その 1 回を許す（allow）・断る答えを書く。message は断るわけ（空でよい）。
// Claude Code の形で、Codex も同じ形を受ける（Codex は、知らない項目があると断る）
func AnswerPermission(out io.Writer, allow bool, message string) {
	decision := map[string]string{"behavior": "allow"}
	if !allow {
		said := "The user declined this tool use."
		if message = strings.TrimSpace(message); message != "" {
			said = "The user declined this tool use and said: " + message
		}
		decision = map[string]string{"behavior": "deny", "message": said}
	}
	_ = json.NewEncoder(out).Encode(map[string]any{"hookSpecificOutput": map[string]any{"hookEventName": "PermissionRequest", "decision": decision}})
}

// CommandCall は、コマンドを実行するツールの入力 input（{"command", "description"?, ...}）の中身（コマンドが読めなければ ok が偽）
func CommandCall(input json.RawMessage) (call aiwire.PermissionCall, ok bool) {
	fields := inputFields(input)
	command := text(fields["command"])
	if command == "" {
		return call, false
	}
	return aiwire.PermissionCall{Kind: aiwire.PermissionCommand, Reason: text(fields["description"]), Text: command, Extra: rest(fields, "command", "description")}, true
}

// EditCall は、ファイル file の old を new に変えるツールの入力 input の中身（known は、file・old・new に当たる入力の名前）
func EditCall(input json.RawMessage, file, old, new string, known ...string) aiwire.PermissionCall {
	return aiwire.PermissionCall{Kind: aiwire.PermissionEdit, Name: file, Text: changed(old, new), Extra: rest(inputFields(input), known...)}
}

// ToolCall は、名前 name のツールに渡す入力 input の中身（形を知らないツール。入力をそのまま出す）
func ToolCall(name string, input json.RawMessage) aiwire.PermissionCall {
	var out bytes.Buffer
	if json.Indent(&out, input, "", "  ") != nil {
		return aiwire.PermissionCall{Kind: aiwire.PermissionTool, Name: name, Text: string(input)}
	}
	return aiwire.PermissionCall{Kind: aiwire.PermissionTool, Name: name, Text: out.String()}
}

func inputFields(input json.RawMessage) map[string]json.RawMessage {
	var fields map[string]json.RawMessage
	_ = json.Unmarshal(input, &fields)
	return fields
}

// text は、JSON の文字列 raw（文字列でなければ空）
func text(raw json.RawMessage) string {
	var s string
	_ = json.Unmarshal(raw, &s)
	return s
}

// rest は、入力 fields のうち known のほかの物（1 行に 1 つ、名前の順）
func rest(fields map[string]json.RawMessage, known ...string) string {
	var lines []string
	for _, name := range slices.Sorted(maps.Keys(fields)) {
		if !slices.Contains(known, name) {
			lines = append(lines, name+": "+string(fields[name]))
		}
	}
	return strings.Join(lines, "\n")
}

// changed は、old を new に変えるときの変わる所（頭と終わりの同じ行は、空白を頭に付けて残す）
func changed(old, new string) string {
	a, b := lines(old), lines(new)
	head := 0
	for head < len(a) && head < len(b) && a[head] == b[head] {
		head++
	}
	tail := 0
	for tail < len(a)-head && tail < len(b)-head && a[len(a)-1-tail] == b[len(b)-1-tail] {
		tail++
	}
	var out []string
	add := func(mark string, lines []string) {
		for _, l := range lines {
			out = append(out, mark+l)
		}
	}
	add(" ", a[:head])
	add("-", a[head:len(a)-tail])
	add("+", b[head:len(b)-tail])
	add(" ", a[len(a)-tail:])
	return strings.Join(out, "\n")
}

func lines(s string) []string {
	if s == "" {
		return nil
	}
	return strings.Split(s, "\n")
}
