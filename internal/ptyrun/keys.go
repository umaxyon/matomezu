// Package ptyrun は、AI のプログラムを疑似端末の中で起動し、利用者の端末とのあいだで入出力を素通しする（matomezu run の中身）。
// 素通しのかたわら、AI のプログラムのフックが知らせるターンの様子と、利用者のキー入力から見た下書きの有無を覚え、
// AI のプログラムが入力を待っていて下書きが無いときだけ、頼まれた文をCLIプロンプトに貼り付けて送る。
// どの AI のプログラムかは知らない（その事情は clients/<AI の名前> が持ち、cmd/matomezu が組み合わせる）
package ptyrun

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// Draft は、利用者のキー入力から見た、AI のプログラムのCLIプロンプトの下書き。
// 打った文字を数え、送った（Enter）・消した（Ctrl+C）で空に戻す。数えきれない操作（履歴を呼び出す・行を消すなど）のあとは、
// 送るか消すまで下書きがあると見る（入力を守る側に倒す）。マウス・フォーカスの知らせと端末の返事は、キーとして数えない
type Draft struct {
	n        int    // 数えた文字の数
	unknown  bool   // 数えきれない操作のあと
	pend     []byte // 前の Feed の終わりで切れた、エスケープの列の頭
	paste    bool   // 括弧付きの貼り付けの中
	keyed    bool   // 最後の Feed にキーがあった（マウスやフォーカスの知らせだけのときは false）
	sent     bool   // 最後の Feed で、CLIプロンプトの物を Enter で送った
	typed    []rune // 打った文字（lost なら当てにならない）
	lost     bool   // 打った文字の並びが分からない操作（カーソル・補完など）のあと
	sentAs   string // 最後に送った文（分からなければ空）
	answered bool   // 最後の Feed に、問いに答えるキー（文字・Enter・Ctrl+C・Esc）があった（矢印などで選んでいるだけのときは false）
	switched bool   // 最後の Feed に、打つ・消す・カーソルを動かす・選ぶのほかのキー（会話を替える・画面を開くかもしれない）があった
	picked   bool   // 最後の Feed に、開いた画面で選ぶ・閉じるキー（Esc・空のCLIプロンプトの ←・PageUp・PageDown）があった（CLIプロンプトでは会話を替えるかもしれない）
	closed   bool   // 最後の Feed に、開いた画面を閉じるキー（Esc・Ctrl+C）があった
	focus    byte   // 最後の Feed で読んだ、最後のフォーカスの知らせ（'I' 入った・'O' 外れた・無ければ 0）
}

// Dirty は、下書きがあると見るか
func (d *Draft) Dirty() bool { return d.unknown || d.n > 0 }

// Keyed は、最後の Feed に利用者のキーがあったか（打ち終えてからの間を数えるのに使う）
func (d *Draft) Keyed() bool { return d.keyed }

// Sent は、最後の Feed で、利用者がCLIプロンプトの物を Enter で送ったか
func (d *Draft) Sent() bool { return d.sent }

// SentText は、最後の Feed で送った文（送っていない・文字の並びが分からなければ空）
func (d *Draft) SentText() string {
	if !d.sent {
		return ""
	}
	return d.sentAs
}

// Aside は、利用者の端末から読んだバイト b を、CLIプロンプトでない所（許可の問いなど）へのキーとして読む: 下書きは変えず、
// エスケープの列と括弧付きの貼り付けの続きだけを追う。問いに答えるキーがあったかを返す
func (d *Draft) Aside(b []byte) (answered bool) {
	other := Draft{pend: d.pend, paste: d.paste}
	other.Feed(b)
	d.pend, d.paste = other.pend, other.paste
	d.keyed, d.sent, d.focus = other.keyed, false, other.focus
	d.switched, d.picked, d.closed = other.switched, other.picked, other.closed
	return other.answered
}

// Switched は、最後の Feed に、打つ・消す・カーソルを動かす・選ぶのほかのキー（会話を替える・画面を開くかもしれない）があったか
func (d *Draft) Switched() bool { return d.switched }

// Picked は、最後の Feed に、開いた画面で選ぶ・閉じるキー（Esc・空のCLIプロンプトの ←・PageUp・PageDown）があったか
func (d *Draft) Picked() bool { return d.picked }

// Closed は、最後の Feed に、開いた画面を閉じるキー（Esc・Ctrl+C）があったか
func (d *Draft) Closed() bool { return d.closed }

// Feed は、利用者の端末から読んだバイト b を読み、下書きを進める
func (d *Draft) Feed(b []byte) {
	d.keyed = false
	d.sent = false
	d.answered = false
	d.switched = false
	d.picked = false
	d.closed = false
	d.focus = 0
	if len(d.pend) > 0 {
		b = append(d.pend, b...)
		d.pend = nil
	}
	for len(b) > 0 {
		if d.paste {
			end := indexOf(b, pasteEnd)
			if end < 0 {
				if cut := partialSuffix(b, pasteEnd); cut > 0 {
					d.add([]rune(string(b[:len(b)-cut]))...)
					d.pend = append([]byte(nil), b[len(b)-cut:]...)
					return
				}
				d.add([]rune(string(b))...)
				return
			}
			d.add([]rune(string(b[:end]))...)
			d.paste = false
			b = b[end+len(pasteEnd):]
			continue
		}
		if b[0] == 0x1b {
			n, complete := d.escape(b)
			if !complete {
				d.pend = append([]byte(nil), b...)
				return
			}
			b = b[n:]
			continue
		}
		r, size := utf8.DecodeRune(b)
		if r == utf8.RuneError && size <= 1 && !utf8.FullRune(b) {
			d.pend = append([]byte(nil), b...)
			return
		}
		d.control(r)
		b = b[size:]
	}
}

var (
	pasteStart = []byte("\x1b[200~")
	pasteEnd   = []byte("\x1b[201~")
)

// control は、エスケープの列でない 1 文字を読む
func (d *Draft) control(r rune) {
	switch r {
	case '\r':
		d.send()
	case 0x03: // Ctrl+C: CLIプロンプトを空にする
		d.submit()
		d.closed = true
	case 0x7f, 0x08:
		d.back()
	case '\n': // Ctrl+J: 改行を足す
		d.add('\n')
	case 0x15, 0x0b, 0x17, 0x19: // Ctrl+U・K・W・Y: 消した・戻した量が分からない
		d.keyed = true
		d.unknown = true
	default:
		if r >= 0x20 || r == '\t' {
			if r != '\t' {
				d.add(r)
			} else {
				d.keyed = true
				d.lost = true // 補完
			}
			return
		}
		d.keyed = true // ほかの Ctrl のキー（画面を切り替えるなど）は下書きを変えない
		if !editKey(r + '@') {
			d.switched = true
		}
	}
}

func (d *Draft) add(r ...rune) {
	d.keyed = true
	d.answered = true
	d.n += len(r)
	d.typed = append(d.typed, r...)
}

func (d *Draft) back() {
	d.keyed = true
	if d.n > 0 {
		d.n--
	}
	if len(d.typed) > 0 {
		d.typed = d.typed[:len(d.typed)-1]
	}
}

// send は、Enter。CLIプロンプトに何かあれば、それを送った
func (d *Draft) send() {
	d.sent = d.Dirty()
	d.sentAs = ""
	if d.sent && !d.unknown && !d.lost {
		d.sentAs = string(d.typed)
	}
	d.submit()
}

func (d *Draft) submit() {
	d.keyed = true
	d.answered = true
	d.n = 0
	d.unknown = false
	d.typed = d.typed[:0]
	d.lost = false
}

// escape は、ESC で始まる b の頭の列を読み、読んだ長さを返す（列が途中で切れていれば complete が false）
func (d *Draft) escape(b []byte) (n int, complete bool) {
	if len(b) == 1 {
		d.esc()
		return 1, true
	}
	switch b[1] {
	case '[':
		return d.csi(b)
	case ']', 'P', '_', '^': // OSC・DCS・APC・PM: 端末の返事
		end := stringEnd(b[2:])
		if end < 0 {
			return 0, false
		}
		return 2 + end, true
	case 'O': // SS3: 矢印などのキー
		if len(b) < 3 {
			return 0, false
		}
		d.cursor(b[2])
		return 3, true
	case 0x1b:
		d.esc()
		return 1, true
	}
	// Alt と一緒に押したキー
	d.keyed = true
	d.unknown = true
	r, size := utf8.DecodeRune(b[1:])
	if !altEditKey(r) {
		d.switched = true
	}
	return 1 + size, true
}

// esc は、Esc のキー。CLIプロンプトに文字があるときは、何が起きるか（CLIプロンプトを消す・前の発言を直すなど）が画面ごとに違うので、下書きを数えきれなくなる
func (d *Draft) esc() {
	d.keyed = true
	d.answered = true
	d.picked = true
	d.closed = true
	d.lost = true
	if d.n > 0 {
		d.unknown = true
	}
}

// cursor は、矢印などのキー（最後の文字 final）。空のCLIプロンプトで上下を押すと、前に送った文がCLIプロンプトに出ることがあるので、下書きを数えきれなくなる
func (d *Draft) cursor(final byte) {
	d.keyed = true
	d.lost = true
	if (final == 'A' || final == 'B') && d.n == 0 {
		d.unknown = true
	}
	switch final {
	case 'A', 'B', 'C', 'D', 'H', 'F':
		if final == 'D' && d.n == 0 {
			d.picked = true // 空のCLIプロンプトの ← は、CLIプロンプトの中で動かない（ほかの物を開くキーと見る）
		}
	default:
		d.switched = true // F1〜F4 など
	}
}

// editKey は、Ctrl と一緒に押すと、打った物を直す・カーソルを動かすキー（大文字の A〜Z）か
func editKey(r rune) bool {
	return strings.ContainsRune("ABDEFHJKNPUWY", r)
}

// altEditKey は、Alt と一緒に押すと、打った物を直す・カーソルを動かすキーか
func altEditKey(r rune) bool {
	return strings.ContainsRune("bfdBFD\x7f\b", r)
}

// csi は、ESC [ で始まる列を読む
func (d *Draft) csi(b []byte) (int, bool) {
	if hasPrefix(b, pasteStart) {
		d.paste = true
		d.keyed = true
		return len(pasteStart), true
	}
	i := 2
	if i < len(b) && b[i] == '<' { // SGR のマウス
		for i < len(b) && (b[i] < 0x40 || b[i] > 0x7e) {
			i++
		}
		if i >= len(b) {
			return 0, false
		}
		return i + 1, true
	}
	if i < len(b) && b[i] == 'M' { // 古い形のマウス（3 バイトが続く）
		if len(b) < 6 {
			return 0, false
		}
		return 6, true
	}
	start := i
	for i < len(b) && b[i] >= 0x20 && b[i] <= 0x3f {
		i++
	}
	if i >= len(b) {
		return 0, false
	}
	final := b[i]
	params := string(b[start:i])
	n := i + 1
	if len(params) > 0 && (params[0] == '?' || params[0] == '>' || params[0] == '=') {
		return n, true // 端末の返事（装置の属性・kitty のキーボードの問いの答えなど）
	}
	switch final {
	case 'I', 'O': // フォーカスの知らせ
		d.focus = final
	case 'R': // カーソルの位置の返事
	case 'u':
		d.kitty(params)
	case '~':
		d.keyed = true
		switch first(params) {
		case 3: // Delete
			d.back()
		case 1, 4, 7, 8: // Home・End
		case 5, 6: // PageUp・PageDown
			d.picked = true
		default:
			d.switched = true // F5 からの機能キーなど
		}
	default:
		d.cursor(final)
	}
	return n, true
}

// kitty は、kitty のキーボードの形のキー（CSI code;mods:event u）
func (d *Draft) kitty(params string) {
	code, mods, event := kittyParams(params)
	if event == 3 { // 離した
		return
	}
	ctrl := mods > 0 && (mods-1)&4 != 0
	alt := mods > 0 && (mods-1)&2 != 0
	shift := mods > 0 && (mods-1)&1 != 0
	switch {
	case code == 13 && !ctrl && !alt && !shift:
		d.send()
	case code == 13:
		d.add('\n') // Shift+Enter などは改行を足す
	case code == 27:
		d.esc()
	case code == 127 || code == 8:
		d.back()
	case ctrl && (code == 'c' || code == 'C'):
		d.submit()
		d.closed = true
	case ctrl || alt:
		d.keyed = true
		d.unknown = true
		if (ctrl && !editKey(unicode.ToUpper(rune(code)))) || (!ctrl && !altEditKey(rune(code))) {
			d.switched = true
		}
	case code == 9:
		d.keyed = true
		d.lost = true // 補完
	case code >= 0x20 && code < 57344: // 文字（57344 からは kitty の機能キー）
		d.add(rune(code))
	default:
		d.keyed = true
		d.lost = true
		d.switched = true // kitty の機能キー（F1 など）
	}
}

// kittyParams は、kitty の列の引数から、キーの番号・修飾・押したか離したかを読む（無い物は 0）
func kittyParams(s string) (code, mods, event int) {
	field := 0
	sub := 0
	num := 0
	has := false
	flush := func() {
		if !has {
			return
		}
		switch {
		case field == 0 && sub == 0:
			code = num
		case field == 1 && sub == 0:
			mods = num
		case field == 1 && sub == 1:
			event = num
		}
		num, has = 0, false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case c >= '0' && c <= '9':
			num = num*10 + int(c-'0')
			has = true
		case c == ':':
			flush()
			sub++
		case c == ';':
			flush()
			field++
			sub = 0
		}
	}
	flush()
	return code, mods, event
}

func first(params string) int {
	n := 0
	for i := 0; i < len(params) && params[i] >= '0' && params[i] <= '9'; i++ {
		n = n*10 + int(params[i]-'0')
	}
	return n
}

// stringEnd は、OSC などの終わり（BEL か ST）の次の位置（無ければ -1）
func stringEnd(b []byte) int {
	for i := 0; i < len(b); i++ {
		if b[i] == 0x07 {
			return i + 1
		}
		if b[i] == 0x1b && i+1 < len(b) && b[i+1] == '\\' {
			return i + 2
		}
	}
	return -1
}

func indexOf(b, sub []byte) int {
	for i := 0; i+len(sub) <= len(b); i++ {
		if hasPrefix(b[i:], sub) {
			return i
		}
	}
	return -1
}

func hasPrefix(b, p []byte) bool {
	if len(b) < len(p) {
		return false
	}
	for i := range p {
		if b[i] != p[i] {
			return false
		}
	}
	return true
}

// partialSuffix は、b の終わりが sub の頭の何バイトと重なるか（重ならなければ 0）
func partialSuffix(b, sub []byte) int {
	for n := min(len(sub)-1, len(b)); n > 0; n-- {
		if hasPrefix(sub, b[len(b)-n:]) {
			return n
		}
	}
	return 0
}
