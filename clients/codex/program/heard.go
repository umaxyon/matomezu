package program

// matomezu の呼び出しの結果に載った知らせが、AI に渡ったか: Codex は、ツールの呼び出しの結果を自分の書いたスクリプトで受け、スクリプトが書き出した物だけを AI に渡す。
// 呼び出しの結果の一部だけを書き出すと、同じ結果に載った知らせは AI に渡らない。会話の記録（rollout の jsonl）には、ツールの呼び出しの結果そのもの（event_msg）と、
// AI に渡した物（response_item の、ツールの出力）が別々に残るので、渡した物だけを読む。
// 会話の記録の形は Codex が公式に約束した物ではないので、頼る所はこのファイルの名前の付いた関数に閉じる。

import (
	"bytes"
	"encoding/json"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// heardMargin は、知らせを呼び出しの結果に載せた時点より、どれだけ前の行まで読むか（マシンの時計が少し戻ることがある）
const heardMargin = time.Minute

// Heard は、時点 since から後に呼び出しの結果に載せた知らせ texts のうち、会話の記録 rollout で AI に全文が渡った物を真にして返す（texts と同じ並び）。
// 読めなければどれも偽
func Heard(rollout string, since time.Time, texts []string) []bool {
	heard := make([]bool, len(texts))
	plain := make([]string, len(texts))
	left := 0
	for i, text := range texts {
		plain[i] = unescaped(text)
		if plain[i] != "" {
			left++
		}
	}
	if left == 0 {
		return heard
	}
	from := since.Add(-heardMargin)
	agentio.ScanBackward(rollout, func(line []byte) bool {
		at, output := toolOutput(line)
		if !at.IsZero() && at.Before(from) {
			return true
		}
		if output == "" {
			return false
		}
		output = unescaped(output)
		for i, text := range plain {
			if text != "" && !heard[i] && strings.Contains(output, text) {
				heard[i] = true
				left--
			}
		}
		return left == 0
	})
	return heard
}

// toolOutput は、会話の記録の 1 行 line の時点と、それが AI に渡したツールの出力なら、その文（違えば空）
func toolOutput(line []byte) (time.Time, string) {
	var l struct {
		Timestamp time.Time `json:"timestamp"`
		Type      string    `json:"type"`
		Payload   struct {
			Type   string          `json:"type"`
			Output json.RawMessage `json:"output"`
		} `json:"payload"`
	}
	if json.Unmarshal(line, &l) != nil {
		return time.Time{}, ""
	}
	if l.Type != "response_item" || (l.Payload.Type != "custom_tool_call_output" && l.Payload.Type != "function_call_output") {
		return l.Timestamp, ""
	}
	var text string
	if json.Unmarshal(l.Payload.Output, &text) == nil {
		return l.Timestamp, text
	}
	var parts []struct {
		Text string `json:"text"`
	}
	if json.Unmarshal(l.Payload.Output, &parts) != nil {
		return l.Timestamp, ""
	}
	var all bytes.Buffer
	for _, p := range parts {
		all.WriteString(p.Text)
	}
	return l.Timestamp, all.String()
}

// unescaped は、文 s から、JSON の文字列にすると変わる所（\ と、それに続く改行の印の n、引用符、改行）を除いた物。
// スクリプトが呼び出しの結果を JSON の文字列にして（何重にでも）書き出しても、同じ文と見分けるため
func unescaped(s string) string {
	var out strings.Builder
	out.Grow(len(s))
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '\\':
			for i+1 < len(s) && s[i+1] == '\\' {
				i++
			}
			if i+1 < len(s) && s[i+1] == 'n' {
				i++
			}
		case '"', '\n':
		default:
			out.WriteByte(s[i])
		}
	}
	return out.String()
}
