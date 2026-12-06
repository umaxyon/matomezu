package ptyrun

import "bytes"

// 端末の知らせ（OSC 9: ESC ] 9 ; 本文 BEL か ST）。AI のプログラムが、デスクトップの知らせとして利用者の端末に書く。
// tmux の中では、ESC を重ねて DCS（ESC P tmux; … ESC \）で包んで書く

var (
	noticeStart        = []byte("\x1b]9;")
	noticeWrappedStart = []byte("\x1bPtmux;\x1b\x1b]9;")
	stringTerm         = []byte("\x1b\\")
)

// noticeLimit は、知らせの列の終わりを待つ上限（これより長く終わらない物は、知らせと見ずにそのまま書く）
const noticeLimit = 8192

// Notices は、AI のプログラムの出力から端末の知らせを拾う
type Notices struct {
	pend []byte // 前の Feed の終わりで切れた、知らせかもしれない列
}

// Feed は、AI のプログラムの出力 b を読み、利用者の端末へ書く物を返す。知らせを読むたびに seen をその本文で呼び、
// seen が true を返した知らせだけを書く物に残す
func (n *Notices) Feed(b []byte, seen func(body string) bool) []byte {
	if len(n.pend) > 0 {
		b = append(n.pend, b...)
		n.pend = nil
	}
	var out []byte
	for len(b) > 0 {
		i := bytes.IndexByte(b, 0x1b)
		if i < 0 {
			return append(out, b...)
		}
		out = append(out, b[:i]...)
		b = b[i:]
		body, size, state := readNotice(b)
		switch state {
		case noticePartial:
			if len(b) <= noticeLimit {
				n.pend = append([]byte(nil), b...)
				return out
			}
			out = append(out, b[0])
			b = b[1:]
		case noticeNone:
			out = append(out, b[0])
			b = b[1:]
		case noticeWhole:
			if seen(body) {
				out = append(out, b[:size]...)
			}
			b = b[size:]
		}
	}
	return out
}

// Waiting は、知らせかもしれない列の続きを待っているか
func (n *Notices) Waiting() bool { return len(n.pend) > 0 }

// Flush は、終わりを待っている列を、知らせと見ずに返す
func (n *Notices) Flush() []byte {
	b := n.pend
	n.pend = nil
	return b
}

type noticeState int

const (
	noticeNone    noticeState = iota // 知らせの列でない
	noticePartial                    // 知らせの列の途中で切れている（続きを待つ）
	noticeWhole                      // 知らせの列が揃っている
)

// readNotice は、ESC で始まる b の頭が知らせの列かを読む（揃っていれば、本文と列の長さ）
func readNotice(b []byte) (body string, size int, state noticeState) {
	for _, start := range [][]byte{noticeStart, noticeWrappedStart} {
		if len(b) < len(start) {
			if bytes.HasPrefix(start, b) {
				state = noticePartial
			}
			continue
		}
		if !bytes.HasPrefix(b, start) {
			continue
		}
		rest := b[len(start):]
		wrapped := len(start) == len(noticeWrappedStart)
		for i := 0; i < len(rest); i++ {
			end := 0
			switch {
			case rest[i] == 0x07:
				end = i + 1
			case rest[i] == 0x1b && i+1 < len(rest) && rest[i+1] == '\\':
				end = i + 2
			case rest[i] == 0x1b && wrapped && i+2 < len(rest) && rest[i+1] == 0x1b && rest[i+2] == '\\':
				end = i + 3 // 包んだ中の ST（ESC ESC \）
			case rest[i] == 0x1b && i+1 == len(rest), rest[i] == 0x1b && wrapped && i+2 == len(rest) && rest[i+1] == 0x1b:
				return "", 0, noticePartial
			default:
				continue
			}
			body = string(rest[:i])
			size = len(start) + end
			if wrapped {
				// 包みの終わり（ESC \）まで含める
				if !bytes.HasPrefix(b[size:], stringTerm) {
					if len(b[size:]) < len(stringTerm) && bytes.HasPrefix(stringTerm, b[size:]) {
						return "", 0, noticePartial
					}
					return "", 0, noticeNone
				}
				size += len(stringTerm)
			}
			return body, size, noticeWhole
		}
		return "", 0, noticePartial
	}
	return "", 0, state
}
