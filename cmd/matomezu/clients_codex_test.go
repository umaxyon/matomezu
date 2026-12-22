package main

import (
	"slices"
	"testing"

	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// compactDue は、TestEndCodexTurn の refresh に書く、会話のコンパクトを受けた印
const compactDue = "(compact)"

// ターンの終わりは、続けさせるなら入力待ちを知らせず、続けさせないなら入力待ちを知らせてから、リフレッシュリクエストのやり方があれば、受けたリフレッシュリクエストを頼む
// （会話のクリアなら文を添えて、会話のコンパクトなら文なしで）。やり方が無くても、続けさせるかは訊く。割り込まれた（続けさせてよくない）ときは、続けさせるかもリフレッシュリクエストも訊かない
func TestEndCodexTurn(t *testing.T) {
	cases := []struct {
		name      string
		event     string
		keepable  bool
		clearable bool
		keep      string
		refresh   string
		want      []string
		out       string
	}{
		{"cannot clear, keeps the turn going", "Stop", true, false, "keep", "text", []string{"keep"}, "keep"},
		{"cannot clear, nothing due", "Stop", true, false, "", "text", []string{"keep", "notify idle"}, ""},
		{"interrupted", "Interrupt", false, false, "keep", "text", []string{"notify idle"}, ""},
		{"keeps the turn going", "Stop", true, true, "keep", "text", []string{"keep"}, "keep"},
		{"refresh", "Stop", true, true, "", "text", []string{"keep", "notify idle", "refresh", "clear then text"}, ""},
		{"compact", "Stop", true, true, "", compactDue, []string{"keep", "notify idle", "refresh", "compact"}, ""},
		{"nothing due", "Stop", true, true, "", "", []string{"keep", "notify idle", "refresh"}, ""},
	}
	for _, c := range cases {
		var got []string
		out := endCodexTurn(c.event, c.keepable, c.clearable, codexTurnEnd{
			notify: func(event string) {
				if event == codexprogram.RunEventIdle {
					event = "idle"
				}
				got = append(got, "notify "+event)
			},
			keep: func() []byte { got = append(got, "keep"); return []byte(c.keep) },
			refresh: func() refreshAsked {
				got = append(got, "refresh")
				switch c.refresh {
				case "":
					return refreshAsked{}
				case compactDue:
					return refreshAsked{Mode: aiwire.RefreshCompact}
				}
				return refreshAsked{Mode: aiwire.RefreshClear, Text: c.refresh}
			},
			clearThen: func(text string) { got = append(got, "clear then "+text) },
			compact:   func() { got = append(got, "compact") },
		})
		if !slices.Equal(got, c.want) || string(out) != c.out {
			t.Errorf("%s: %v %q, want %v %q", c.name, got, out, c.want, c.out)
		}
	}
}

// Codex の MCP は、matomezu run の中でも外でも呼び出しの会話の id を添え（開き直した会話の参加者を引く）、セッションの終わりを知るプロセスと watch だけが違う
func TestCodexMCP(t *testing.T) {
	for _, c := range []struct {
		inRun bool
		ends  string
		watch []string
	}{{false, "mcp", codexprogram.WatchArgs}, {true, "program", nil}} {
		got := codexMCP(c.inRun, "/work")
		if !got.CallSession || got.SessionEndsWith != c.ends || !slices.Equal(got.WatchArgs, c.watch) || got.DevDir != "/work" || len(got.Experimental) == 0 {
			t.Fatalf("in run %v: %+v", c.inRun, got)
		}
	}
}

// matomezu run が会話を渡した watch は、その会話だけを、Codex の本体と一緒に終わる物として伝える。共有の常駐でない Codex の会話は伝えない
func TestCodexWatchOpened(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	given := codexWatchCmd{Host: "12", Opened: "S1"}.watch()
	if got := given.Opened.sessions(); !slices.Equal(got, []string{"S1"}) || !given.Opened.endWithHost || !given.Opened.atStart {
		t.Fatalf("given: %v %v", got, given.Opened.endWithHost)
	}
	bare := codexWatchCmd{Host: "12"}.watch()
	if got := bare.Opened.sessions(); got != nil || bare.Opened.endWithHost || bare.Opened.atStart {
		t.Fatalf("not the daemon: %v %v", got, bare.Opened.endWithHost)
	}
}
