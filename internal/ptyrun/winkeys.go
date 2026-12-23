package ptyrun

import (
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"
)

// Windows の端末が送るキーの列（win32-input-mode。ESC [ Vk;Sc;Uc;Kd;Cs;Rc _）を読み書きする。
// Windows の疑似端末は、利用者の端末にこの形でキーを送るよう頼む（頼みを通さないと、Shift+Enter などが見分けられない）

// shiftEnter は、Shift+Enter を押して離したキーの列
const shiftEnter = "\x1b[13;28;13;1;16;1_\x1b[13;28;13;0;16;1_"

// winKeys は、キーの列を、下書きの覚え（Draft）が読む形（ふつうの端末のキーと、kitty のキーの形）に直す。ほかのバイトはそのまま通す
type winKeys struct {
	pend []byte // 途中で切れた列の頭
	high rune   // 2 つで 1 字になる字の、先に届いた半分
}

// 修飾のキー（Cs の印）
const (
	winAlt   = 0x01 | 0x02
	winCtrl  = 0x04 | 0x08
	winShift = 0x10
)

func (k *winKeys) plain(b []byte) []byte {
	if len(k.pend) == 0 && !strings.Contains(string(b), "\x1b[") {
		return b
	}
	b = append(k.pend, b...)
	k.pend = nil
	var out []byte
	for len(b) > 0 {
		if b[0] != 0x1b || len(b) < 2 || b[1] != '[' {
			out = append(out, b[0])
			b = b[1:]
			continue
		}
		i := 2
		for i < len(b) && (b[i] >= '0' && b[i] <= '9' || b[i] == ';') {
			i++
		}
		if i == len(b) {
			k.pend = append([]byte(nil), b...)
			break
		}
		if b[i] != '_' {
			out = append(out, b[:i+1]...)
			b = b[i+1:]
			continue
		}
		out = append(out, k.key(string(b[2:i]))...)
		b = b[i+1:]
	}
	return out
}

// key は、列の引数 params のキーを直した物
func (k *winKeys) key(params string) string {
	f := [6]int{5: 1} // 省いた引数は 0、繰り返しの数だけ 1
	for i, s := range strings.SplitN(params, ";", 6) {
		n := 0
		for _, c := range s {
			if c < '0' || c > '9' || n > 0xffff {
				return ""
			}
			n = n*10 + int(c-'0')
		}
		if s != "" {
			f[i] = n
		}
	}
	vk, char, down, mods, times := f[0], rune(f[2]), f[3] != 0, f[4], min(max(f[5], 1), 100)
	if !down {
		return ""
	}
	if char != 0 {
		if utf16.IsSurrogate(char) {
			if k.high == 0 {
				k.high = char
				return ""
			}
			char = utf16.DecodeRune(k.high, char)
		}
		k.high = 0
	}
	alt, ctrl, shift := mods&winAlt != 0, mods&winCtrl != 0, mods&winShift != 0
	one := ""
	switch {
	case vk == 13 && (shift || alt):
		one = "\x1b[13;2u"
	case vk == 27:
		one = "\x1b[27u"
	case vk == 8:
		one = "\x7f"
	case vk == 9 && shift:
		one = "\x1b[Z"
	case char != 0 && alt && !ctrl:
		one = "\x1b" + string(char)
	case char != 0:
		one = string(char)
	default:
		one = winNamed[vk]
	}
	return strings.Repeat(one, times)
}

// winNamed は、文字の無いキー（仮想キーの番号）の、ふつうの端末の列。無い物（修飾のキー・IME など）は、キーと数えない
var winNamed = map[int]string{
	33: "\x1b[5~", 34: "\x1b[6~", 35: "\x1b[F", 36: "\x1b[H",
	37: "\x1b[D", 38: "\x1b[A", 39: "\x1b[C", 40: "\x1b[B", 45: "\x1b[2~", 46: "\x1b[3~",
	112: "\x1bOP", 113: "\x1bOQ", 114: "\x1bOR", 115: "\x1bOS", 116: "\x1b[15~", 117: "\x1b[17~",
	118: "\x1b[18~", 119: "\x1b[19~", 120: "\x1b[20~", 121: "\x1b[21~", 122: "\x1b[23~", 123: "\x1b[24~",
}

// loneChar は、キーの無い ASCII の字の列（キーをふつうの列で送る端末では、矢印や貼り付けの括弧の列が、Windows によって 1 字ずつこの形になって届く）
var loneChar = regexp.MustCompile("\x1b\\[0;0;([0-9]{2,3});([01]);0;1_")

// joinChars は、b の loneChar を元の字に戻す（この形のまま渡すと、矢印が Esc と字になる）
func joinChars(b []byte) []byte {
	return loneChar.ReplaceAllFunc(b, func(m []byte) []byte {
		f := loneChar.FindSubmatch(m)
		n, err := strconv.Atoi(string(f[1]))
		switch {
		case err != nil || n < 0x1b || n > 0x7e:
			return m
		case f[2][0] == '0':
			return nil
		}
		return []byte{byte(n)}
	})
}

// cutWait は、途中で切れたキーの列の続きを待つ間（過ぎたら、利用者が Esc だけを押したと読む）
const cutWait = 30 * time.Millisecond

// cutKey は、途中で切れたキーの列で終わる物
var cutKey = regexp.MustCompile("\x1b(?:O|\\[[0-9;?<]*)?$")

// wholeKeys は、端末から読んだ塊 chunks の次の物。1 字ずつになった列は元に戻し（joinChars）、列の途中で切れていれば、続きをつなぐ
// （疑似端末は、1 度に書かれた物の終わりの ESC を Esc のキーと読むので、切れたまま渡すと、矢印が Esc と字になる）
func wholeKeys(chunks <-chan []byte) (b []byte, ok bool) {
	b, ok = <-chunks
	for b = joinChars(b); ok && cutKey.Match(b); b = joinChars(b) {
		select {
		case more, open := <-chunks:
			if !open {
				return b, true
			}
			b = append(b, more...)
		case <-time.After(cutWait):
			return b, true
		}
	}
	return b, ok
}
