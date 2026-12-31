package ptyrun

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

// 利用者のキー入力から見た下書きの有無（AI のプログラムが有効にするマウス・フォーカス・kitty のキーボード・括弧付きの貼り付けを含む）
func TestDraft(t *testing.T) {
	cases := []struct {
		name  string
		feeds []string
		dirty bool
	}{
		{"nothing", nil, false},
		{"typed", []string{"abc"}, true},
		{"typed and sent", []string{"abc\r"}, false},
		{"typed then erased", []string{"ab\x7f\x7f"}, false},
		{"japanese then erased", []string{"日本\x7f\x7f"}, false},
		{"ctrl+c clears", []string{"abc\x03"}, false},
		{"ctrl+u cannot be counted", []string{"abc\x15"}, true},
		{"ctrl+u is cleared by enter", []string{"abc\x15\r"}, false},
		{"history on empty input", []string{"\x1b[A"}, true},
		{"cursor in a draft", []string{"ab\x1b[D\x7f\x7f"}, false},
		{"pasted", []string{"\x1b[200~line1\nline2\x1b[201~"}, true},
		{"pasted and sent", []string{"\x1b[200~line1\nline2\x1b[201~\r"}, false},
		{"paste split across reads", []string{"\x1b[200~ab", "c\x1b[20", "1~"}, true},
		{"paste split then sent", []string{"\x1b[200~ab", "c\x1b[20", "1~\r"}, false},
		{"mouse move", []string{"\x1b[<35;10;5M\x1b[<0;10;5m"}, false},
		{"focus in and out", []string{"\x1b[I\x1b[O"}, false},
		{"terminal replies", []string{"\x1b[12;40R\x1b[?62;22c\x1b[?7u\x1b]11;rgb:0000/0000/0000\x07"}, false},
		{"kitty enter", []string{"abc\x1b[13u"}, false},
		{"kitty shift+enter adds a line", []string{"\x1b[13;2u"}, true},
		{"kitty release is not a key", []string{"\x1b[13;1:3u"}, false},
		{"kitty ctrl+c", []string{"abc\x1b[99;5u"}, false},
		{"kitty backspace", []string{"a\x1b[127u"}, false},
		{"kitty esc on empty input", []string{"\x1b[27u"}, false},
		{"esc in a draft", []string{"ab\x1b"}, true},
		{"esc on empty input", []string{"\x1b"}, false},
		{"delete key", []string{"a\x1b[3~"}, false},
		{"utf-8 split across reads", []string{"\xe6\x97", "\xa5"}, true},
		{"csi split across reads", []string{"\x1b[<35;1", "0;5M"}, false},
	}
	for _, c := range cases {
		var d Draft
		for _, f := range c.feeds {
			d.Feed([]byte(f))
		}
		if d.Dirty() != c.dirty {
			t.Errorf("%s: dirty %v, want %v", c.name, d.Dirty(), c.dirty)
		}
	}
}

// マウスやフォーカスの知らせだけなら、キーを押した時を進めない
func TestKeysTime(t *testing.T) {
	var g Gate
	t0 := time.Unix(1000, 0)
	g.Keys([]byte("\x1b[I\x1b[<35;1;1M"), t0)
	if !g.LastKey.IsZero() {
		t.Errorf("focus and mouse moved LastKey to %v", g.LastKey)
	}
	g.Keys([]byte("a"), t0)
	if !g.LastKey.Equal(t0) {
		t.Errorf("LastKey %v, want %v", g.LastKey, t0)
	}
}

// 打ってよいのは、入力を待っていて、下書きが無く、最後のキーから間が空いた時だけ。違う会話は無いと答える
func TestGateCheck(t *testing.T) {
	now := time.Unix(1000, 0)
	idle := func() *Gate {
		g := &Gate{}
		g.Note(EventSession, "s1")
		g.Note(EventTurn, "s1")
		g.Note(EventIdle, "s1")
		return g
	}
	cases := []struct {
		name    string
		gate    func() *Gate
		session string
		want    Verdict
	}{
		{"no hook yet", func() *Gate { return &Gate{} }, "s1", VerdictWait},
		{"idle", idle, "s1", VerdictType},
		{"other conversation", idle, "s2", VerdictAbsent},
		{"busy", func() *Gate { g := idle(); g.Note(EventTurn, "s1"); return g }, "s1", VerdictWait},
		{"asking", func() *Gate { g := idle(); g.Note(EventAsk, "s1"); return g }, "s1", VerdictWait},
		{"asked then tool ran", func() *Gate { g := idle(); g.Note(EventAsk, "s1"); g.Note(EventTool, "s1"); return g }, "s1", VerdictWait},
		{"compaction keeps idle", func() *Gate { g := idle(); g.Note(EventOther, "s1"); return g }, "s1", VerdictType},
		{"draft", func() *Gate { g := idle(); g.Keys([]byte("ab"), now.Add(-time.Minute)); return g }, "s1", VerdictWait},
		{"just typed", func() *Gate { g := idle(); g.Keys([]byte("ab\x7f\x7f"), now.Add(-Quiet/2)); return g }, "s1", VerdictWait},
		{"typed and erased a while ago", func() *Gate { g := idle(); g.Keys([]byte("ab\x7f\x7f"), now.Add(-Quiet)); return g }, "s1", VerdictType},
		// /new のように会話を新しくするコマンドのあとは、次のフックまでどの会話か分からない
		{"sent a command", func() *Gate { g := idle(); g.Keys([]byte("/new\r"), now.Add(-time.Minute)); return g }, "s1", VerdictWait},
		{"sent, then the prompt hook", func() *Gate {
			g := idle()
			g.Keys([]byte("hi\r"), now.Add(-time.Minute))
			g.Note(EventTurn, "s1")
			g.Note(EventIdle, "s1")
			return g
		}, "s1", VerdictType},
		{"enter on an empty input", func() *Gate { g := idle(); g.Keys([]byte("\r"), now.Add(-time.Minute)); return g }, "s1", VerdictType},
		{"cleared with ctrl+c", func() *Gate { g := idle(); g.Keys([]byte("ab\x03"), now.Add(-time.Minute)); return g }, "s1", VerdictType},
		// 許可を求めている間のキーは、その問いへの答え（CLIプロンプトの下書きでない）
		{"answered a permission with a number", func() *Gate {
			g := idle()
			g.Note(EventTurn, "s1")
			g.Note(EventAsk, "s1")
			g.Keys([]byte("3"), now.Add(-time.Minute))
			g.Note(EventTool, "s1")
			g.Note(EventIdle, "s1")
			return g
		}, "s1", VerdictType},
		{"a draft typed after answering a permission counts", func() *Gate {
			g := idle()
			g.Note(EventTurn, "s1")
			g.Note(EventAsk, "s1")
			g.Keys([]byte("\x1b[B"), now.Add(-time.Minute))
			g.Keys([]byte("\r"), now.Add(-time.Minute))
			g.Keys([]byte("ab"), now.Add(-time.Minute))
			g.Note(EventIdle, "s1")
			return g
		}, "s1", VerdictWait},
		{"a draft typed before the permission stays", func() *Gate {
			g := idle()
			g.Note(EventTurn, "s1")
			g.Keys([]byte("ab"), now.Add(-time.Minute))
			g.Note(EventAsk, "s1")
			g.Keys([]byte("1"), now.Add(-time.Minute))
			g.Note(EventTool, "s1")
			g.Note(EventIdle, "s1")
			return g
		}, "s1", VerdictWait},
		{"keys to a permission still wait for quiet", func() *Gate {
			g := idle()
			g.Note(EventAsk, "s1")
			g.Keys([]byte("3"), now.Add(-Quiet/2))
			g.Note(EventIdle, "s1")
			return g
		}, "s1", VerdictWait},
	}
	for _, c := range cases {
		if got := c.gate().Check(c.session, now); got != c.want {
			t.Errorf("%s: %s, want %s", c.name, got, c.want)
		}
	}
}

// 会話を空にしたあとは、どの会話あてでも、入力を待っていて下書きが無く、キーが止んでいれば打ってよい。
// 利用者が会話を空にするコマンドを送ったときも同じ（ほかのコマンド・文字の並びが分からないときは、次のフックまで待つ）
func TestGateFresh(t *testing.T) {
	now := time.Unix(1000, 0)
	idle := func() *Gate {
		g := &Gate{Clears: []string{"/clear"}}
		g.Note(EventIdle, "s1")
		return g
	}
	cleared := func() *Gate { g := idle(); g.Cleared(); return g }
	sent := func(keys string) func() *Gate {
		return func() *Gate { g := idle(); g.Keys([]byte(keys), now.Add(-time.Minute)); return g }
	}
	cases := []struct {
		name string
		gate func() *Gate
		want Verdict
	}{
		{"cleared", cleared, VerdictType},
		{"the user typed meanwhile", func() *Gate { g := cleared(); g.Keys([]byte("ab"), now.Add(-time.Minute)); return g }, VerdictWait},
		{"just pressed a key", func() *Gate { g := cleared(); g.Keys([]byte("a\x7f"), now); return g }, VerdictWait},
		{"busy", func() *Gate { g := cleared(); g.Phase = PhaseBusy; return g }, VerdictWait},
		{"then the new conversation's hook", func() *Gate { g := cleared(); g.Note(EventIdle, "s2"); return g }, VerdictAbsent},
		{"the user sent /clear", sent("/clear\r"), VerdictType},
		{"the user sent /clear with a typo fixed", sent("/cleaf\x7fr\r"), VerdictType},
		{"the user sent a pasted /clear", sent("\x1b[200~/clear\x1b[201~\r"), VerdictType},
		{"the user sent another command", sent("/model\r"), VerdictWait},
		{"the user completed a command", sent("/cl\t\r"), VerdictWait},
		{"the user moved the cursor", sent("/clear\x1b[D\r"), VerdictWait},
	}
	for _, c := range cases {
		if got := c.gate().Check("s1", now); got != c.want {
			t.Errorf("%s: %s, want %s", c.name, got, c.want)
		}
	}
}

// 会話を替えないコマンドが開いた画面を閉じて空の CLIプロンプトに戻ったら、次に送るコマンドも読める（続けて別の画面を開いて閉じても、会話を忘れない）
func TestGateKeepsAfterAClosedScreen(t *testing.T) {
	now := time.Unix(1000, 0)
	for _, closing := range []string{"\x1b", "\x1b[B\x1b", "ab\x1b\x1b", "\x03"} {
		g := &Gate{Keeps: []string{"/model", "/pwd"}, Clears: []string{"/new"}, Screen: ScreenPrompt}
		g.Note(EventSession, "s1")
		g.Note(EventIdle, "s1")
		for _, sent := range []string{"/model\r", "/pwd\r"} {
			g.Keys([]byte(sent), now.Add(-time.Minute))
			g.Shown(ScreenOther)
			g.Keys([]byte(closing), now.Add(-time.Minute))
			g.Shown(ScreenPrompt)
			if got := g.Check("s1", now); got != VerdictType {
				t.Errorf("%q closed by %q: %s, want type", sent, closing, got)
			}
		}
	}
}

// 画面を写しているときの、会話を替えないコマンド・画面を開くキー・Vim mode
func TestGateScreen(t *testing.T) {
	now := time.Unix(1000, 0)
	ago := now.Add(-time.Minute)
	idle := func() *Gate {
		g := &Gate{Keeps: []string{"/model", "/pwd"}, Screen: ScreenOther}
		g.Note(EventSession, "s1")
		g.Note(EventIdle, "s1")
		g.Shown(ScreenPrompt)
		return g
	}
	// keys は、キーを順に押し、それぞれのあとに画面が shown と書き直されたとする（"" は書き直されないまま）
	type press struct {
		keys  string
		shown Screen
	}
	pressed := func(ps ...press) func() *Gate {
		return func() *Gate {
			g := idle()
			for _, p := range ps {
				g.Keys([]byte(p.keys), ago)
				if p.shown != "" {
					g.Shown(p.shown)
				}
			}
			return g
		}
	}
	cases := []struct {
		name string
		gate func() *Gate
		want Verdict
	}{
		{"idle", idle, VerdictType},
		{"shift+tab", pressed(press{"\x1b[Z", ScreenPrompt}), VerdictType},
		{"kitty shift+tab", pressed(press{"\x1b[9;2u", ScreenPrompt}), VerdictType},
		{"shift+tab while a screen is open", pressed(press{"\x1b[Z", ScreenOther}), VerdictWait},
		{"a screen is open", func() *Gate { g := idle(); g.Shown(ScreenOther); return g }, VerdictWait},
		// 会話を替えないコマンドの画面で選び、閉じたあと
		{"picked a model", pressed(press{"/model\r", ScreenOther}, press{"\x1b[B", ScreenOther}, press{"\r", ScreenOther}, press{"\r", ScreenPrompt}), VerdictType},
		{"closed /model with esc", pressed(press{"/model\r", ScreenOther}, press{"\x1b", ScreenPrompt}), VerdictType},
		{"/model still open", pressed(press{"/model\r", ScreenOther}, press{"\x1b[B", ScreenOther}), VerdictWait},
		{"ctrl+x while /model is open", pressed(press{"/model\r", ScreenOther}, press{"\x18a", ScreenOther}, press{"\r", ScreenPrompt}), VerdictWait},
		{"kitty: picked and closed with esc", pressed(press{"/model\r", ScreenOther}, press{"\x1b[13u", ScreenOther}, press{"\x1b[27u", ScreenPrompt}), VerdictType},
		{"kitty: ctrl+x", pressed(press{"\x1b[120;5u", ScreenOther}, press{"\r", ScreenPrompt}), VerdictWait},
		{"pageup on the prompt", pressed(press{"\x1b[5~", ScreenPrompt}), VerdictWait},
		{"pageup in /model", pressed(press{"/model\r", ScreenOther}, press{"\x1b[5~\r", ScreenPrompt}), VerdictType},
		{"home and end", pressed(press{"ab\x1b[1~\x1b[4~\x7f\x7f", ScreenPrompt}), VerdictType},
		{"/pwd prints and returns", pressed(press{"/pwd\r", ScreenPrompt}), VerdictType},
		{"/model, before the screen is drawn", pressed(press{"/model\r", ""}), VerdictWait},
		// 閉じたすぐあと、写しが書き直される前に、前の発言（/resume など）を呼び出して送った
		{"esc, then history sent before redraw", pressed(press{"/model\r", ScreenOther}, press{"\x1b", ""}, press{"\x1b[A\r", ScreenPrompt}), VerdictWait},
		{"another command", pressed(press{"/resume\r", ScreenOther}, press{"\x1b", ScreenPrompt}), VerdictWait},
		{"completed command", pressed(press{"/mod\t\r", ScreenOther}, press{"\x1b", ScreenPrompt}), VerdictWait},
		{"ctrl+x then a letter", pressed(press{"\x18a", ScreenOther}, press{"\r", ScreenPrompt}), VerdictWait},
		{"ctrl+t", pressed(press{"\x14", ScreenOther}, press{"q", ScreenPrompt}), VerdictWait},
		{"left on empty", pressed(press{"\x1b[D", ScreenPrompt}), VerdictWait},
		{"f2", pressed(press{"\x1bOQ", ScreenOther}), VerdictWait},
		{"editing keys keep the conversation", pressed(press{"ab\x01\x05\x1b[D\x1b[C\x7f\x7f", ScreenPrompt}), VerdictType},
		{"alt+b keeps the conversation", pressed(press{"ab\x1bb\x03", ScreenPrompt}), VerdictType},
		{"esc keeps nothing", pressed(press{"\x1b", ScreenPrompt}), VerdictWait},
		{"then the prompt hook", func() *Gate { g := pressed(press{"\x1b", ScreenPrompt})(); g.Note(EventIdle, "s1"); return g }, VerdictType},
		// Vim mode: 文字を入れないキーでも、画面が空なら打ってよい
		{"vim normal keys", pressed(press{"jdd", ScreenPrompt}), VerdictType},
		// 下書きは空と数えるが、画面に文字が残っている
		{"vim put then backspace", pressed(press{"p\x7f", ScreenOther}), VerdictWait},
		// ターンの中で /model の画面を開き、ターンが終わっても開いたまま
		{"opened during a turn", func() *Gate {
			g := idle()
			g.Note(EventTurn, "s1")
			g.Keys([]byte("/model\r"), ago)
			g.Shown(ScreenOther)
			g.Note(EventIdle, "s1")
			return g
		}, VerdictWait},
	}
	for _, c := range cases {
		if got := c.gate().Check("s1", now); got != c.want {
			t.Errorf("%s: %s, want %s", c.name, got, c.want)
		}
	}
}

// Keys は、許可を求めている間に問いに答えるキー（文字・Enter・Esc・Ctrl+C）を読んだときだけ、答えたと返す（矢印で選ぶだけ・問いの無いときのキー・答えたあとのキーは返さない）
func TestKeysTellAnAnswer(t *testing.T) {
	now := time.Now()
	g := &Gate{}
	g.Note(EventTurn, "s1")
	if g.Keys([]byte("1"), now) {
		t.Fatal("a key while not asking was an answer")
	}
	g.Note(EventAsk, "s1")
	if g.Keys([]byte("\x1b[B"), now) {
		t.Fatal("an arrow was an answer")
	}
	if !g.Keys([]byte("\r"), now) {
		t.Fatal("enter on a permission was not an answer")
	}
	if g.Keys([]byte("a"), now) {
		t.Fatal("a key after the answer was an answer")
	}
	for _, key := range []string{"3", "\x1b", "\x03"} {
		g.Note(EventAsk, "s1")
		if !g.Keys([]byte(key), now) {
			t.Errorf("%q on a permission was not an answer", key)
		}
	}
}

// 割り込まれたターンの終わりにフックを出さない AI のプログラムでは、ターンの間の Esc か Ctrl+C のあと、空の CLIプロンプトに戻ったらターンは終わった
func TestGateInterruptIdles(t *testing.T) {
	now := time.Unix(1000, 0)
	busy := func(idles bool) *Gate {
		g := &Gate{InterruptIdles: idles, Screen: ScreenOther}
		g.Note(EventTurn, "s1")
		return g
	}
	cases := []struct {
		name string
		run  func(g *Gate)
		gate func() *Gate
		want Verdict
	}{
		{"esc then prompt", func(g *Gate) { g.Keys([]byte{0x1b}, now.Add(-time.Minute)); g.Shown(ScreenPrompt) }, func() *Gate { return busy(true) }, VerdictType},
		{"ctrl+c then prompt", func(g *Gate) { g.Keys([]byte{0x03}, now.Add(-time.Minute)); g.Shown(ScreenPrompt) }, func() *Gate { return busy(true) }, VerdictType},
		{"esc without the option", func(g *Gate) { g.Keys([]byte{0x1b}, now.Add(-time.Minute)); g.Shown(ScreenPrompt) }, func() *Gate { return busy(false) }, VerdictWait},
		{"prompt without esc", func(g *Gate) { g.Shown(ScreenPrompt) }, func() *Gate { return busy(true) }, VerdictWait},
		{"esc, then the turn went on", func(g *Gate) {
			g.Keys([]byte{0x1b}, now.Add(-time.Minute))
			g.Note(EventTool, "s1")
			g.Shown(ScreenPrompt)
		}, func() *Gate { return busy(true) }, VerdictWait},
	}
	for _, c := range cases {
		g := c.gate()
		c.run(g)
		if got := g.Check("s1", now); got != c.want {
			t.Errorf("%s: %s, want %s", c.name, got, c.want)
		}
	}
}

// 開き直した会話は、フックの知らせがまだ無いときだけ、入力を待っていると覚える
func TestGateReopened(t *testing.T) {
	var g Gate
	g.Reopened("")
	if !g.Unheard() {
		t.Fatal("an empty session was noted")
	}
	g.Reopened("S1")
	if g.Session != "S1" || g.Phase != PhaseIdle {
		t.Fatalf("%+v", g)
	}
	g.Reopened("S2")
	if g.Session != "S1" {
		t.Fatalf("noted twice: %+v", g)
	}
	var heard Gate
	heard.Note(EventTurn, "S3")
	was := heard.Phase
	heard.Reopened("S1")
	if heard.Session != "S3" || heard.Phase != was {
		t.Fatalf("a hook came first: %+v", heard)
	}
}

func TestGateManyConversations(t *testing.T) {
	now := time.Now()
	type note struct {
		event   Event
		session string
	}
	cases := []struct {
		name  string
		many  bool
		notes []note
		sent  string // 利用者が送った文（notes のあと）
		after []note
		want  map[string]Verdict
	}{
		{"one conversation goes on by its own hooks", true, []note{{EventSession, "A"}, {EventTurn, "A"}}, "hi\r", []note{{EventIdle, "A"}}, map[string]Verdict{"A": VerdictType}},
		{"the one behind does not take the front", true, []note{{EventSession, "A"}, {EventSession, "B"}, {EventTurn, "B"}, {EventIdle, "B"}, {EventTool, "A"}}, "", nil, map[string]Verdict{"A": VerdictGiveUp, "B": VerdictType, "C": VerdictAbsent}},
		{"a new one in front of a running turn takes input", true, []note{{EventSession, "A"}, {EventTurn, "A"}, {EventSession, "B"}}, "", nil, map[string]Verdict{"A": VerdictGiveUp, "B": VerdictType}},
		{"unknown front stays unknown", true, []note{{EventSession, "A"}, {EventSession, "B"}, {EventIdle, "B"}}, "/resume\r", []note{{EventIdle, "A"}}, map[string]Verdict{"A": VerdictWait, "B": VerdictWait}},
		{"a turn brings the one behind to the front", true, []note{{EventSession, "A"}, {EventSession, "B"}, {EventIdle, "B"}}, "/resume\r", []note{{EventTurn, "A"}, {EventIdle, "A"}}, map[string]Verdict{"A": VerdictType, "B": VerdictGiveUp}},
		{"a kept command keeps the front", true, []note{{EventSession, "A"}, {EventSession, "B"}, {EventTurn, "B"}, {EventIdle, "B"}}, "/compact\r", []note{{EventCompacted, "B"}}, map[string]Verdict{"A": VerdictGiveUp, "B": VerdictType}},
		{"the one behind compacts after a kept command", true, []note{{EventSession, "A"}, {EventSession, "B"}, {EventIdle, "B"}}, "/compact\r", []note{{EventCompacted, "A"}}, map[string]Verdict{"A": VerdictGiveUp, "B": VerdictType}},
		{"a command picked from the list compacted the front", true, []note{{EventSession, "A"}, {EventSession, "B"}, {EventIdle, "B"}}, "/comp\r", []note{{EventCompacted, "B"}}, map[string]Verdict{"A": VerdictGiveUp, "B": VerdictType}},
		{"another conversation compacts after an unknown command", true, []note{{EventSession, "A"}, {EventSession, "B"}, {EventIdle, "B"}}, "/resume\r", []note{{EventCompacted, "A"}}, map[string]Verdict{"A": VerdictWait, "B": VerdictWait}},
		{"the front was left while it compacts", true, []note{{EventSession, "A"}, {EventSession, "B"}, {EventIdle, "B"}}, "/compact\r/resume\r", []note{{EventCompacted, "B"}}, map[string]Verdict{"A": VerdictWait, "B": VerdictWait}},
		{"the front was left while a picked command compacts it", true, []note{{EventSession, "A"}, {EventSession, "B"}, {EventIdle, "B"}}, "/comp\r/resume\r", []note{{EventCompacted, "B"}}, map[string]Verdict{"A": VerdictWait, "B": VerdictWait}},
		{"a running turn compacts by itself", true, []note{{EventSession, "A"}, {EventSession, "B"}, {EventTurn, "B"}}, "/resume\r", []note{{EventCompacted, "B"}, {EventIdle, "B"}}, map[string]Verdict{"A": VerdictWait, "B": VerdictWait}},
		{"other programs find the conversation by its compaction", false, []note{{EventSession, "A"}, {EventSession, "B"}, {EventIdle, "B"}}, "/other\r", []note{{EventCompacted, "B"}}, map[string]Verdict{"A": VerdictAbsent, "B": VerdictType}},
		{"other programs follow every hook", false, []note{{EventSession, "A"}, {EventSession, "B"}, {EventIdle, "A"}}, "", nil, map[string]Verdict{"A": VerdictType, "B": VerdictAbsent}},
	}
	for _, c := range cases {
		g := &Gate{ManyConversations: c.many, Keeps: []string{"/compact"}}
		for _, n := range c.notes {
			g.Note(n.event, n.session)
		}
		if c.sent != "" {
			for line := range strings.SplitAfterSeq(c.sent, "\r") { // 端末は、Enter ごとに分けて渡す
				g.Keys([]byte(line), now.Add(-2*Quiet))
			}
		}
		for _, n := range c.after {
			g.Note(n.event, n.session)
		}
		for session, want := range c.want {
			if got := g.Check(session, now); got != want {
				t.Errorf("%s: %s is %s, want %s", c.name, session, got, want)
			}
		}
	}
}

// 開いた画面を閉じるキーのあと、画面が書き直される前に打った字は忘れない（会話を替えるコマンドを見落とすと、前の会話あての文を、別の会話に打つ）
func TestGateTypedBeforeTheClosedScreenIsDrawn(t *testing.T) {
	now := time.Unix(1000, 0)
	for _, keys := range [][]string{{"\x1b", "/resume"}, {"\x1b", "/res", "ume"}, {"\x1b\x1b[B/resume"}} {
		g := &Gate{Keeps: []string{"/model"}, Screen: ScreenPrompt}
		g.Note(EventSession, "s1")
		g.Note(EventIdle, "s1")
		g.Keys([]byte("/model\r"), now.Add(-time.Minute))
		g.Shown(ScreenOther)
		for _, k := range keys {
			g.Keys([]byte(k), now.Add(-time.Minute))
		}
		g.Shown(ScreenPrompt)
		g.Keys([]byte("\r"), now.Add(-time.Minute))
		g.Shown(ScreenPrompt)
		if got := g.Check("s1", now); got != VerdictWait {
			t.Errorf("%q: %s, want wait", keys, got)
		}
	}
}

// 頼まれて打ったコンパクトの間に利用者が会話を替えたら、済んでも前の会話には打たない
func TestGateLeftWhileCompacting(t *testing.T) {
	now := time.Now()
	g := &Gate{ManyConversations: true, Compacting: true}
	g.Note(EventSession, "A")
	g.Note(EventSession, "B")
	g.Keys([]byte("/resume\r"), now.Add(-2*Quiet))
	g.Note(EventCompacted, "B")
	if got := g.Check("B", now); got != VerdictWait {
		t.Errorf("%s, want wait", got)
	}
}

// ターンのフックを聞いたかは、ターンの id で見る（サブエージェントのターンが間に入っても、前のターンを忘れない）。言えないときは、聞いていないとしない
func TestMissed(t *testing.T) {
	named := func() *Gate {
		g := &Gate{}
		g.NoteTurn(EventSession, "")
		g.NoteTurn(EventTurn, "t1")
		g.NoteTurn(EventTurn, "sub")
		g.NoteTurn(EventTool, "t2")
		return g
	}
	old := named()
	old.NoteTurn(EventTurn, "")
	full := named()
	for i := range heardMost {
		full.NoteTurn(EventTurn, fmt.Sprint("n", i))
	}
	for _, c := range []struct {
		name string
		g    *Gate
		turn string
		want bool
	}{
		{"heard, with a subagent's turn after it", named(), "t1", false},
		{"heard only from a tool", named(), "t2", false},
		{"not heard", named(), "t3", true},
		{"nothing heard yet", &Gate{}, "t1", true},
		{"no turn id asked", named(), "", false},
		{"a hook that does not tell its turn", old, "t3", false},
		{"older than what is kept", full, "n0", false},
	} {
		if got := c.g.Missed(c.turn); got != c.want {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
	}
	if len(full.heard) != heardMost {
		t.Errorf("kept %d turns, want %d", len(full.heard), heardMost)
	}
}
