package ptyrun

import "testing"

// 写しは、読めない出力でも止まらない
func TestScreenOddOutput(t *testing.T) {
	for _, b := range []string{"@\x1b[-1", "\x1b[999;999H\x1b[?1049h\x1b[5;3r\x1b[10L\x1b[10M", "日本語\x1b[1;200H字"} {
		ScreenRowsForTest([]byte(b), 5, 2)
	}
}
