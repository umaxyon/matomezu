package main

import (
	"slices"
	"testing"

	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
)

// ターンの終わりは、続けさせるなら入力待ちを知らせず、続けさせないなら入力待ちを知らせてから、リフレッシュリクエストの文を頼む。
// 割り込まれた・会話を空にできないときは、続けさせるかもリフレッシュリクエストも訊かない
func TestEndCodexTurn(t *testing.T) {
	cases := []struct {
		name      string
		event     string
		clearable bool
		keep      string
		refresh   string
		want      []string
		out       string
	}{
		{"cannot clear", "Stop", false, "keep", "text", []string{"notify idle"}, ""},
		{"interrupted", "Interrupt", false, "keep", "text", []string{"notify idle"}, ""},
		{"keeps the turn going", "Stop", true, "keep", "text", []string{"keep"}, "keep"},
		{"refresh", "Stop", true, "", "text", []string{"keep", "notify idle", "refresh", "clear then text"}, ""},
		{"nothing due", "Stop", true, "", "", []string{"keep", "notify idle", "refresh"}, ""},
	}
	for _, c := range cases {
		var got []string
		out := endCodexTurn(c.event, c.clearable, codexTurnEnd{
			notify: func(event string) {
				if event == codexprogram.RunEventIdle {
					event = "idle"
				}
				got = append(got, "notify "+event)
			},
			keep:      func() []byte { got = append(got, "keep"); return []byte(c.keep) },
			refresh:   func() string { got = append(got, "refresh"); return c.refresh },
			clearThen: func(text string) { got = append(got, "clear then "+text) },
		})
		if !slices.Equal(got, c.want) || string(out) != c.out {
			t.Errorf("%s: %v %q, want %v %q", c.name, got, out, c.want, c.out)
		}
	}
}
