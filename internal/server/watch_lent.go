package server

// 貸した知らせの覚え: 通り道に渡した知らせの文を覚え、AI の話しかけがその知らせで起きた物かを見分ける。知らせの決まりは watch.go

import (
	"strings"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// lentWakesMax は、通り道に貸した知らせの文を覚えておく数
const lentWakesMax = 64

// rememberLent は、通り道に貸した知らせの文 text を覚える。古い物から忘れる。渡せたかの結果を待たずに覚える
// （AI のプログラムがその知らせでターンを始め、そのフックが結果より先に着くことがある）（h.mu を持って呼ぶ）
func (h *Hub) rememberLent(text string) {
	if text == "" {
		return
	}
	h.lentWakes = append(h.lentWakes, text)
	if len(h.lentWakes) > lentWakesMax {
		h.lentWakes = h.lentWakes[len(h.lentWakes)-lentWakesMax:]
	}
}

// WokenBy は、ターンの入力 prompt が、通り道に貸した知らせの文そのものか、その幾つかを改行でつないだだけの物か（知らせをそのまま利用者の入力の道で受ける AI のプログラムのターンは、それで知らせで始まったと分かる。
// AI が動いている間に届いた知らせは、AI のプログラムが 1 つの入力にまとめることがある）。利用者の文が混じっていれば当たらない。
// 会話を起こす決まり文（aiwire.WakeCallText）だけの入力にも当たる（いつでも）。当たった貸した文は忘れる（同じ文で始まる次のターンは、利用者の入力と見る）
func (h *Hub) WokenBy(prompt string) bool {
	prompt = strings.TrimSpace(prompt)
	if prompt == "" {
		return false
	}
	if prompt == aiwire.WakeCallText {
		return true
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	used := lentCover(prompt, h.lentWakes, map[int]bool{})
	if used == nil {
		return false
	}
	kept := h.lentWakes[:0:0]
	for i, text := range h.lentWakes {
		if !used[i] {
			kept = append(kept, text)
		}
	}
	h.lentWakes = kept
	return true
}

// lentCover は、prompt を、lent の文（used の物を除き、1 つは 1 度だけ）を改行でつないだだけの物として読めるなら、使った文の位置を返す（読めなければ nil）
func lentCover(prompt string, lent []string, used map[int]bool) map[int]bool {
	for i, text := range lent {
		if used[i] {
			continue
		}
		rest, ok := strings.CutPrefix(prompt, text)
		if !ok {
			continue
		}
		used[i] = true
		if rest == "" {
			return used
		}
		if next, ok := strings.CutPrefix(rest, "\n"); ok {
			if got := lentCover(next, lent, used); got != nil {
				return got
			}
		}
		delete(used, i)
	}
	return nil
}
