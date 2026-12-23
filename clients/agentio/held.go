package agentio

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// 会話に文を足せないフックで受けた文を、足せるフックが走るまでファイルに書き留める所

// HoldText は、文 text を、フォルダ dir のファイル name に書き留めた物の後ろに足す（dir か text が空なら何もしない）。
// フックは重なって走るので、1 回の書き込みで足す（常駐は同じ文を 1 度しか渡さず、消えた文は届かない）
func HoldText(dir, name, text string) {
	if dir == "" || strings.TrimSpace(text) == "" {
		return
	}
	f, err := os.OpenFile(filepath.Join(dir, name), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	_, _ = f.WriteString(text + "\n")
	_ = f.Close()
}

// TakeText は、フォルダ dir のファイル name に書き留めた文を読んで消す（無ければ空）。
// 読む間に足された文を消さないよう、先にファイルを別の名前に移してから読む
func TakeText(dir, name string) string {
	if dir == "" {
		return ""
	}
	taken := filepath.Join(dir, name+fmt.Sprintf(".%d", os.Getpid()))
	if os.Rename(filepath.Join(dir, name), taken) != nil {
		return ""
	}
	b, _ := os.ReadFile(taken)
	_ = os.Remove(taken)
	return strings.TrimSpace(string(b))
}

// DropHeldTexts は、フォルダ dir に書き留めた文のうち、書いてから most を超えた物を消す
func DropHeldTexts(dir string, most time.Duration) {
	if dir == "" {
		return
	}
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		if info, err := e.Info(); err == nil && info.Mode().IsRegular() && time.Since(info.ModTime()) > most {
			_ = os.Remove(filepath.Join(dir, e.Name()))
		}
	}
}

// CutText は、文 text を、長くとも most 字の頭と、残りに分ける（できれば行の切れ目で。収まれば残りは空）
func CutText(text string, most int) (head, rest string) {
	r := []rune(text)
	if len(r) <= most {
		return text, ""
	}
	cut := most
	for i := most; i > most/2; i-- {
		if r[i-1] == '\n' {
			cut = i
			break
		}
	}
	return strings.TrimSpace(string(r[:cut])), strings.TrimSpace(string(r[cut:]))
}
