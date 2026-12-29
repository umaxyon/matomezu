package agentio

import (
	"bytes"
	"io"
	"os"
)

const (
	// transcriptChunk は、ファイルを後ろから読む 1 度の大きさ
	transcriptChunk = 256 << 10
	// transcriptScan は、ScanBackward が会話の記録を後ろから読む合計の上限
	transcriptScan = 16 << 20
)

// ReadBackward は、ファイル path を後ろから most バイトまで塊で読み、塊ごとに stop に渡して、stop が真を返した所で止める（most は塊の切れ目で見る）。
// last は、ファイルの頭まで読んだ塊か。止まったかを返す（開けない・読めない・終わりまで止まらなければ偽）
func ReadBackward(path string, most int64, stop func(chunk []byte, last bool) bool) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	end, err := f.Seek(0, io.SeekEnd)
	if err != nil {
		return false
	}
	for read := int64(0); end > 0 && read < most; {
		size := min(int64(transcriptChunk), end)
		buf := make([]byte, size)
		if _, err := f.ReadAt(buf, end-size); err != nil && err != io.EOF {
			return false
		}
		end -= size
		read += size
		if stop(buf, end == 0) {
			return true
		}
	}
	return false
}

// ScanBackward は、会話の記録 path（1 行に JSON 1 つ）を後ろから 1 行ずつ stop に渡し、stop が真を返した所で止める。
// 止まったかを返す（記録が無い・読めない・読む合計の上限までに止まらなければ偽）。塊の大きさより長い行も 1 行として渡す。
// 書きかけの最後の行（改行で終わっていない物）は渡さない
func ScanBackward(path string, stop func(line []byte) bool) bool {
	if path == "" {
		return false
	}
	var head []byte // 1 つ後ろの塊の、まだ行の頭が見えていない分
	first := true
	return ReadBackward(path, transcriptScan, func(chunk []byte, last bool) bool {
		text := append(chunk, head...)
		if first {
			// 書きかけの最後の行（最後の改行より後）を落とす。改行がまだ見えなければ、もう 1 つ前の塊と合わせて探す
			cut := bytes.LastIndexByte(text, '\n')
			if cut < 0 {
				head = text
				return false
			}
			first = false
			text = text[:cut+1]
		}
		lines := bytes.Split(text, []byte("\n"))
		if !last {
			head = append([]byte(nil), lines[0]...)
			lines = lines[1:]
		}
		for i := len(lines) - 1; i >= 0; i-- {
			if stop(lines[i]) {
				return true
			}
		}
		return false
	})
}
