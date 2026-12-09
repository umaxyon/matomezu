package ptyrun

import (
	"bytes"
	"sync"
)

// textWatch は、中の AI のプログラムの出力から端末の制御の列を除いた文に、待つ文が出たかを見る（出力のかたまりの切れ目をまたいで見る）。
// 空白は数えずに比べる（画面を描き直すプログラムは、空白を書かずにカーソルを動かして飛ばすことがある）。出力を Write で受ける
type textWatch struct {
	mu   sync.Mutex
	want []byte // 待つ文から空白を除いた物（空なら見ていない）
	tail []byte // 制御の列と空白を除いた文の後ろ（待つ文より 1 バイト短い分まで）
	seen bool
	esc  escState
}

// escState は、端末の制御の列のどこを読んでいるか
type escState int

const (
	escNone   escState = iota // 文
	escStart                  // ESC の次
	escInter                  // ESC と中間のバイトの次（ESC ( B など）
	escCSI                    // ESC [ の中
	escString                 // ESC ] などの文字列の中（BEL か ESC \ で終わる）
	escStrEnd                 // 文字列の中の ESC の次
)

// Watch は、待つ文 want を見始める（前に見た文は捨てる）
func (w *textWatch) Watch(want string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.want, w.tail, w.seen = bytes.ReplaceAll([]byte(want), []byte(" "), nil), nil, false
}

// Stop は、見るのをやめ、Watch からあとに待つ文が出たかを答える
func (w *textWatch) Stop() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	seen := w.seen
	w.want, w.tail, w.seen = nil, nil, false
	return seen
}

// Write は、出力 b を読む（見ていない間も、制御の列の切れ目を追う）
func (w *textWatch) Write(b []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	watching := len(w.want) > 0 && !w.seen
	for _, c := range b {
		if w.text(c) && watching && c != ' ' {
			w.tail = append(w.tail, c)
		}
	}
	if watching {
		if bytes.Contains(w.tail, w.want) {
			w.seen, w.tail = true, nil
		} else if keep := len(w.want) - 1; len(w.tail) > keep {
			w.tail = append(w.tail[:0], w.tail[len(w.tail)-keep:]...)
		}
	}
	return len(b), nil
}

// text は、バイト c を読み、制御の列の外の、文として書かれるバイトか
func (w *textWatch) text(c byte) bool {
	switch w.esc {
	case escStart:
		switch {
		case c == '[':
			w.esc = escCSI
		case c == ']' || c == 'P' || c == 'X' || c == '^' || c == '_':
			w.esc = escString
		case c >= 0x20 && c <= 0x2f:
			w.esc = escInter
		default:
			w.esc = escNone
		}
	case escInter:
		if c >= 0x30 && c <= 0x7e {
			w.esc = escNone
		}
	case escCSI:
		if c >= 0x40 && c <= 0x7e {
			w.esc = escNone
		}
	case escString:
		switch c {
		case 0x07:
			w.esc = escNone
		case 0x1b:
			w.esc = escStrEnd
		}
	case escStrEnd:
		if c == '\\' {
			w.esc = escNone
		} else {
			w.esc = escString
		}
	default:
		if c == 0x1b {
			w.esc = escStart
			return false
		}
		return c >= 0x20 && c != 0x7f
	}
	return false
}
