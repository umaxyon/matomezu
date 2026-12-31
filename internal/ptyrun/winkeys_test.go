package ptyrun

import (
	"strings"
	"testing"
	"time"
)

// Windows の端末のキーの列は、ふつうの端末のキーとして下書きに数える
func TestWinKeys(t *testing.T) {
	const (
		aKey     = "\x1b[65;30;97;1;0;1_\x1b[65;30;97;0;0;1_"
		shift    = "\x1b[16;42;0;1;16;1_\x1b[16;42;0;0;0;1_"
		enter    = "\x1b[13;28;13;1;0;1_\x1b[13;28;13;0;0;1_"
		ctrlC    = "\x1b[17;29;0;1;8;1_\x1b[67;46;3;1;8;1_\x1b[67;46;3;0;8;1_"
		emoji    = "\x1b[0;0;55357;1;0;1_\x1b[0;0;56832;1;0;1_"
		up       = "\x1b[38;72;0;1;256;1_\x1b[38;72;0;0;256;1_"
		threeA   = "\x1b[65;30;97;1;0;3_"
		escKey   = "\x1b[27;1;27;1;0;1_\x1b[27;1;27;0;0;1_"
		altGrAt  = "\x1b[81;16;64;1;9;1_"
		imeStart = "\x1b[229;0;0;1;0;1_"
	)
	for _, c := range []struct{ name, in, want string }{
		{"plain bytes", "ab\x1b[A\x1b[I日本", "ab\x1b[A\x1b[I日本"},
		{"a letter, pressed and released", aKey, "a"},
		{"only a modifier", shift, ""},
		{"Enter", enter, "\r"},
		{"Shift+Enter", shiftEnter, "\x1b[13;2u"},
		{"Shift+Tab", "\x1b[9;15;9;1;16;1_", "\x1b[Z"},
		{"Ctrl+C", ctrlC, "\x03"},
		{"a character of two units", emoji, "😀"},
		{"an arrow", up, "\x1b[A"},
		{"a key held down", threeA, "aaa"},
		{"Esc", escKey, "\x1b[27u"},
		{"AltGr", altGrAt, "@"},
		{"an input method", imeStart, ""},
	} {
		var k winKeys
		if got := string(k.plain([]byte(c.in))); got != c.want {
			t.Errorf("%s: %q, want %q", c.name, got, c.want)
		}
		var cut winKeys // 列の途中（ESC [ のあと）で切れても同じ
		got := ""
		for rest := c.in; rest != ""; {
			n := min(len(rest), 7)
			got += string(cut.plain([]byte(rest[:n])))
			rest = rest[n:]
		}
		if strings.HasPrefix(c.in, "\x1b[") && len(c.in) < 30 && got != c.want {
			t.Errorf("%s, cut: %q, want %q", c.name, got, c.want)
		}
	}
}

// 1 字ずつになって届いた列（矢印・貼り付けの括弧）は、元の列に戻す
func TestJoinChars(t *testing.T) {
	var in strings.Builder
	for _, r := range "\x1b[B\x1b[200~xy\x1b[201~" {
		in.WriteString("\x1b[0;0;")
		in.WriteString(itoa(int(r)))
		in.WriteString(";1;0;1_")
	}
	if got := string(joinChars([]byte(in.String()))); got != "\x1b[B\x1b[200~xy\x1b[201~" {
		t.Errorf("%q", got)
	}
	for _, same := range []string{"\x1b[27;1;27;1;0;1_", "\x1b[0;0;26085;1;0;1_", "\x1b[65;30;97;1;0;1_"} {
		if got := string(joinChars([]byte(same))); got != same {
			t.Errorf("%q became %q", same, got)
		}
	}
}

func itoa(n int) string {
	s := ""
	for ; n > 0; n /= 10 {
		s = string(rune('0'+n%10)) + s
	}
	return s
}

// slow の疑似端末では、改行を Shift+Enter で打ち、文の終わりが画面に出てから Enter を送る。
// その間も鍵は空いていて（Hello に答え、出力が進む）、利用者のキーは Enter のあとに渡る
func TestTypeKeyByKey(t *testing.T) {
	h, out, socket := serveHostWith(t, 5*time.Second, Options{Newline: NewlineShiftEnter})
	h.slow = true
	h.screen = newScreen(80, 24)
	defer h.screen.close()
	h.gate.Note(EventIdle, "S")
	done := make(chan Result)
	go func() {
		got, _ := Type(t.Context(), socket, "S", "one\ntwo-the-end")
		done <- got
	}()
	waitFor(t, func() bool { return strings.Contains(out.String(), "two-the-end") })
	if got, want := out.String(), "\x1b[200~one"+shiftEnter+"two-the-end\x1b[201~"; got != want {
		t.Errorf("typed %q, want %q", got, want)
	}
	h.typeKeys("z")
	if _, err := Hello(t.Context(), socket); err != nil {
		t.Errorf("Hello while typing: %v", err)
	}
	if strings.Contains(out.String(), "z") || strings.Contains(out.String(), "\r") {
		t.Errorf("sent before the text arrived: %q", out.String())
	}
	_, _ = screenWriter{h}.Write([]byte("one\r\ntwo-the-end"))
	waitFor(t, func() bool { return strings.HasSuffix(out.String(), "\rz") })
	h.mu.Lock()
	h.gate.Note(EventTurn, "S")
	h.mu.Unlock()
	if got := <-done; got != Delivered {
		t.Errorf("Type = %q", got)
	}
}

// slow で、送ったのにターンが始まらなければ Enter を 1 度だけ送り直す。そのあいだに利用者がキーを押していれば送り直さない
func TestTypeKeyByKeySendsEnterAgain(t *testing.T) {
	for _, keyed := range []bool{false, true} {
		h, out, socket := serveHostWith(t, 5*time.Second, Options{})
		h.slow = true
		h.screen = newScreen(80, 24)
		defer h.screen.close()
		h.gate.Note(EventIdle, "S")
		done := make(chan Result)
		go func() {
			got, _ := Type(t.Context(), socket, "S", "hi")
			done <- got
		}()
		waitFor(t, func() bool { return strings.Contains(out.String(), "hi") })
		_, _ = screenWriter{h}.Write([]byte("hi"))
		waitFor(t, func() bool { return strings.Contains(out.String(), "\r") })
		if keyed {
			h.typeKeys("z")
		}
		if got := <-done; got != Unstarted {
			t.Errorf("Type = %q", got)
		}
		want := 2
		if keyed {
			want = 1
		}
		if got := strings.Count(out.String(), "\r"); got != want {
			t.Errorf("keyed %v: %d Enters, want %d", keyed, got, want)
		}
	}
}

// slow で、送ったあとに話しかけのほかのフックが来ていれば、文は届いてターンが動いているので、Enter を送り直さない（許可の問いが出ていれば、その選択を決めてしまう）
func TestTypeKeyByKeyLeavesTheQuestionAlone(t *testing.T) {
	for _, event := range []Event{EventAsk, EventTool, EventOther} {
		h, out, socket := serveHostWith(t, 5*time.Second, Options{})
		h.slow = true
		h.screen = newScreen(80, 24)
		defer h.screen.close()
		h.gate.Note(EventIdle, "S")
		done := make(chan Result)
		go func() {
			got, _ := Type(t.Context(), socket, "S", "hi")
			done <- got
		}()
		waitFor(t, func() bool { return strings.Contains(out.String(), "\r") })
		h.mu.Lock()
		h.gate.Note(event, "S")
		h.mu.Unlock()
		if got := <-done; got != Unstarted {
			t.Errorf("%s: Type = %q", event, got)
		}
		if got := strings.Count(out.String(), "\r"); got != 1 {
			t.Errorf("%s: %d Enters, want 1", event, got)
		}
	}
}

// typeKeys は、利用者がキー s を打つ
func (h *runner) typeKeys(s string) { h.keys(strings.NewReader(s)) }

func waitFor(t *testing.T, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(5 * time.Second); !ok(); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("timed out")
		}
	}
}

// 切れて届いたキーの列はつなぎ、Esc だけのキーは少し待ってからそのまま渡す
func TestWholeKeys(t *testing.T) {
	chunks := make(chan []byte, 6)
	for _, s := range []string{"\x1b", "[4", "0;80;0;1;256;1_", "\x1b[0;0;27;1;0;1_", "\x1b[0;0;91;1;0;1_\x1b[0;0;66;1;0;1_", "a"} {
		chunks <- []byte(s)
	}
	for _, want := range []string{"\x1b[40;80;0;1;256;1_", "\x1b[B", "a"} {
		if got, ok := wholeKeys(chunks); !ok || string(got) != want {
			t.Errorf("%q, %v, want %q", got, ok, want)
		}
	}
	chunks <- []byte("\x1b")
	if got, ok := wholeKeys(chunks); !ok || string(got) != "\x1b" {
		t.Errorf("Esc alone: %q, %v", got, ok)
	}
	close(chunks)
	if _, ok := wholeKeys(chunks); ok {
		t.Error("read after the end")
	}
}

// slow で、フックがまだ 1 つも来ていなくても、Enter を送ったあとに打った文の下の画面が変わっていれば（許可の問いなど）、送り直さない。
// 初めの Enter が改行になっただけなら、文の下には空の行が増えるだけなので、送り直す
func TestEnterAgain(t *testing.T) {
	const box = "> say hello\r\n+-------+\r\n  42% context, ? for shortcuts"
	for _, c := range []struct {
		name, after string
		want        int
	}{
		{"same", box, 2},
		{"line", "> say hello\r\n|\r\n+-------+\r\n  43% context, ? for shortcuts", 2},
		{"question", "> say hello\r\n\r\nRun rm -rf build?\r\n> 1. Yes\r\n  2. No", 1},
		{"gone", "Run rm -rf build?\r\n> 1. Yes\r\n  2. No", 1},
	} {
		t.Run(c.name, func(t *testing.T) {
			h, out, socket := serveHostWith(t, 5*time.Second, Options{})
			h.slow = true
			h.startWait = time.Second
			h.screen = newScreen(80, 24)
			defer h.screen.close()
			h.gate.Note(EventIdle, "S")
			done := make(chan Result)
			go func() {
				got, _ := Type(t.Context(), socket, "S", "say hello")
				done <- got
			}()
			waitFor(t, func() bool { return strings.Contains(out.String(), "say hello") })
			_, _ = screenWriter{h}.Write([]byte(box))
			waitFor(t, func() bool { return strings.Contains(out.String(), "\r") })
			_, _ = screenWriter{h}.Write([]byte("\x1b[2J\x1b[H" + c.after))
			if got := <-done; got != Unstarted {
				t.Errorf("Type = %q", got)
			}
			if got := strings.Count(out.String(), "\r"); got != c.want {
				t.Errorf("%d Enters, want %d", got, c.want)
			}
		})
	}
}
