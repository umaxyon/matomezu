package ptyrun

import (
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
	}
	for _, c := range cases {
		if got := c.gate().Check(c.session, now); got != c.want {
			t.Errorf("%s: %s, want %s", c.name, got, c.want)
		}
	}
}
