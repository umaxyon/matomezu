package ptyrun

import (
	"io"
	"strings"
	"sync"

	"github.com/charmbracelet/x/vt"
)

// screen は、AI のプログラムの出力から、利用者の端末に出ている画面を写し持つ。
// 端末の画面の写しのライブラリ（charmbracelet/x/vt）は、ptyrun ではこのファイルだけが読み、その型を外に出さない
type screen struct {
	mu     sync.Mutex
	term   *vt.Emulator
	broken bool // 写しが出力を読めずに止まった（そのあとは写さない）
}

func newScreen(cols, rows int) *screen {
	if cols <= 0 || rows <= 0 {
		cols, rows = 80, 24
	}
	s := &screen{term: vt.NewEmulator(cols, rows)}
	// 写しは端末の問い（カーソルの位置など）に返事を書く。返事は本物の端末が書くので、読んで捨てる（読まないと書き込みが止まる）
	go func() { _, _ = io.Copy(io.Discard, s.term) }()
	return s
}

// write は、出力 b を写す。写しが止まった（ライブラリが読めなかった）ら false
func (s *screen) write(b []byte) bool {
	return s.guard(func() { _, _ = s.term.Write(b) })
}

// rows は、写した画面の行（上から。右の空白は除く）
func (s *screen) rows() (lines []string, ok bool) {
	ok = s.guard(func() {
		lines = strings.Split(s.term.String(), "\n")
		for i, l := range lines {
			lines[i] = strings.TrimRight(l, " ")
		}
	})
	if !ok {
		return nil, false
	}
	return lines, true
}

func (s *screen) resize(cols, rows int) {
	if cols > 0 && rows > 0 {
		s.guard(func() { s.term.Resize(cols, rows) })
	}
}

// guard は、写しが止まっていなければ f を動かす。ライブラリが落ちたら、写しを止める。f を動かせたら true
func (s *screen) guard(f func()) (ok bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.broken {
		return false
	}
	defer func() {
		if recover() != nil {
			s.broken = true
			ok = false
		}
	}()
	f()
	return true
}

func (s *screen) close() { _ = s.term.Close() }

// ScreenRowsForTest は、大きさ cols×rows の画面の写しに出力 b を書いたあとの行（使う側が、渡す読み方を録った出力で確かめる）
func ScreenRowsForTest(b []byte, cols, rows int) []string {
	s := newScreen(cols, rows)
	defer s.close()
	s.write(b)
	lines, _ := s.rows()
	return lines
}
