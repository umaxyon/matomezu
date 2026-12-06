package ptyrun

import (
	"testing"
	"time"
)

// AI のプログラムの出力から端末の知らせを拾い、seen が書くと答えた物だけを残す（ほかの出力は変えない）
func TestNotices(t *testing.T) {
	cases := []struct {
		name   string
		feeds  []string
		write  bool
		out    string
		bodies []string
	}{
		{"plain output", []string{"abc\x1b[1mdef"}, false, "abc\x1b[1mdef", nil},
		{"notice with bel kept away", []string{"a\x1b]9;Approval requested: ls\x07b"}, false, "ab", []string{"Approval requested: ls"}},
		{"notice written when told", []string{"a\x1b]9;done\x07b"}, true, "a\x1b]9;done\x07b", []string{"done"}},
		{"notice with st", []string{"\x1b]9;done\x1b\\x"}, false, "x", []string{"done"}},
		{"other osc passes", []string{"\x1b]0;title\x07\x1b]8;;http://a\x1b\\"}, false, "\x1b]0;title\x07\x1b]8;;http://a\x1b\\", nil},
		{"split across reads", []string{"a\x1b", "]9;Appr", "oval requested: ls", "\x07b"}, false, "ab", []string{"Approval requested: ls"}},
		{"wrapped for tmux", []string{"\x1bPtmux;\x1b\x1b]9;done\x07\x1b\\x"}, false, "x", []string{"done"}},
		{"wrapped split", []string{"\x1bPtmux;\x1b\x1b]9;done\x07\x1b", "\\x"}, false, "x", []string{"done"}},
		{"other dcs passes", []string{"\x1bPq#0\x1b\\"}, false, "\x1bPq#0\x1b\\", nil},
	}
	for _, c := range cases {
		var n Notices
		var bodies []string
		out := ""
		for _, f := range c.feeds {
			out += string(n.Feed([]byte(f), func(body string) bool {
				bodies = append(bodies, body)
				return c.write
			}))
		}
		out += string(n.Flush())
		if out != c.out {
			t.Errorf("%s: out %q, want %q", c.name, out, c.out)
		}
		if len(bodies) != len(c.bodies) || (len(bodies) > 0 && bodies[0] != c.bodies[0]) {
			t.Errorf("%s: bodies %q, want %q", c.name, bodies, c.bodies)
		}
	}
}

// 終わらない列は、上限を超えたら知らせと見ずに書く
func TestNoticesLimit(t *testing.T) {
	var n Notices
	long := "\x1b]9;" + string(make([]byte, noticeLimit))
	out := n.Feed([]byte(long), func(string) bool { return false })
	if string(out) != long || n.Waiting() {
		t.Errorf("out %d bytes, waiting %v", len(out), n.Waiting())
	}
}

// 途中で切れた列は、続きを待ち、Flush でそのまま返す
func TestNoticesFlush(t *testing.T) {
	var n Notices
	if out := n.Feed([]byte("ab\x1b]9;x"), func(string) bool { return false }); string(out) != "ab" || !n.Waiting() {
		t.Fatalf("out %q, waiting %v", out, n.Waiting())
	}
	if out := n.Flush(); string(out) != "\x1b]9;x" || n.Waiting() {
		t.Errorf("flush %q", out)
	}
}

// 許可を求めた知らせのあとのキーは問いへの答えで、下書きに数えない。知らせは、端末のフォーカスが外れているときだけ書く
func TestGateNoticed(t *testing.T) {
	g := Gate{Phase: PhaseBusy, Session: "s"}
	t0 := time.Unix(1000, 0)
	if g.Noticed(EventAsk) {
		t.Error("written while focused")
	}
	g.Keys([]byte("3"), t0)
	g.Note(EventIdle, "s")
	if g.Draft.Dirty() {
		t.Error("the answer counted as a draft")
	}
	if got := g.Check("s", t0.Add(Quiet)); got != VerdictType {
		t.Errorf("after the answer: %v", got)
	}
	g.Keys([]byte("\x1b[O"), t0.Add(2*Quiet))
	if !g.Noticed(EventOther) {
		t.Error("not written while away")
	}
	if g.Phase != PhaseIdle {
		t.Errorf("other notice changed the phase: %v", g.Phase)
	}
	g.Keys([]byte("\x1b[I"), t0.Add(3*Quiet))
	if g.Noticed(EventOther) {
		t.Error("written after focus came back")
	}
}
