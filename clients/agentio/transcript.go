package agentio

import (
	"bytes"
	"io"
	"os"
)

// ContextUse は、会話 1 つの今のコンテキストの量（Used。トークン）と、棒の上限（AIScale。トークン）
type ContextUse struct {
	Used    int64
	AIScale int64
}

// NoContextUse は、コンテキストの量が読めないときの値
var NoContextUse = ContextUse{}

// WithScale は、使用量が読めても AI の上限が分からないときだけ、棒の共通の目安 200K を使う。
// 自動圧縮の設定は変えない。利用者が棒の上限を指定していれば、画面でそちらが優先される。
func WithScale(used, scale int64) ContextUse {
	if used <= 0 {
		return NoContextUse
	}
	if scale <= 0 {
		scale = 200_000
	}
	return ContextUse{Used: used, AIScale: scale}
}

const (
	// transcriptChunk は、会話の記録を後ろから読む 1 度の大きさ
	transcriptChunk = 256 << 10
	// transcriptScan は、会話の記録を後ろから読む合計の上限
	transcriptScan = 16 << 20
)

// ScanBackward は、会話の記録 path（1 行に JSON 1 つ）を後ろから 1 行ずつ stop に渡し、stop が真を返した所で止める。
// 止まったかを返す（記録が無い・読めない・読む合計の上限までに止まらなければ偽）。塊の大きさより長い行も 1 行として渡す。
// 書きかけの最後の行（改行で終わっていない物）は渡さない
func ScanBackward(path string, stop func(line []byte) bool) bool {
	if path == "" {
		return false
	}
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	end, err := f.Seek(0, io.SeekEnd)
	if err != nil {
		return false
	}
	var head []byte // 1 つ後ろの塊の、まだ行の頭が見えていない分
	first := true
	for read := int64(0); end > 0 && read < transcriptScan; {
		size := min(int64(transcriptChunk), end)
		buf := make([]byte, size)
		if _, err := f.ReadAt(buf, end-size); err != nil && err != io.EOF {
			return false
		}
		end -= size
		read += size
		text := append(buf, head...)
		if first {
			// 書きかけの最後の行（最後の改行より後）を落とす。改行がまだ見えなければ、もう 1 つ前の塊と合わせて探す
			cut := bytes.LastIndexByte(text, '\n')
			if cut < 0 {
				head = text
				continue
			}
			first = false
			text = text[:cut+1]
		}
		lines := bytes.Split(text, []byte("\n"))
		if end > 0 {
			head = append([]byte(nil), lines[0]...)
			lines = lines[1:]
		} else {
			head = nil
		}
		for i := len(lines) - 1; i >= 0; i-- {
			if stop(lines[i]) {
				return true
			}
		}
	}
	return false
}
