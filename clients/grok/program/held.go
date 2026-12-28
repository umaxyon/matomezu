package program

import (
	"path/filepath"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// Held は、Grok の AI に渡せるフックが走るまで文を書き留め、フックどうしが伝え合う印を置く、会話ごとのファイルの所（端末版もアプリも、話しかけのフックの答えだけでは AI に文を渡しきれない）
type Held struct {
	Dir string // 書き留めるフォルダ（空なら書き留めない）
}

// Hold は、会話 session の AI に渡す文 text を、渡せるフックが走るまで書き留める
func (h Held) Hold(session, text string) {
	if name := HeldFile(session); name != "" {
		agentio.HoldText(h.Dir, name, text)
	}
}

// Take は、会話 session の AI に渡す、書き留めた文（1 度に渡せる長さまで。残りは次のフックのために書き留め直す）
func (h Held) Take(session string) string {
	name := HeldFile(session)
	if name == "" {
		return ""
	}
	head, rest := agentio.CutText(agentio.TakeText(h.Dir, name), TextMost)
	h.Hold(session, rest)
	return head
}

// heldFor は、書き留めた文を残しておく長さ（閉じたまま、これより長く開き直されない会話の物は捨てる）
const heldFor = 30 * 24 * time.Hour

// turnSuffix は、そのターンの間だけ要る文（ターンの始まり方。aiwire.WokenText）を書き留めるファイルの名前の終わり
const turnSuffix = ".turn"

// HoldTurn は、会話 session の、そのターンの間だけ要る文 text を書き留める
func (h Held) HoldTurn(session, text string) {
	if name := HeldFile(session); name != "" {
		agentio.HoldText(h.Dir, name+turnSuffix, text)
	}
}

// TakeTurn は、会話 session の、そのターンの間だけ要る文を読んで消す。ターンの終わりには渡さない（これだけのために続けさせない）
func (h Held) TakeTurn(session string) string {
	name := HeldFile(session)
	if name == "" {
		return ""
	}
	return agentio.TakeText(h.Dir, name+turnSuffix)
}

// DropOld は、長く開き直されない会話の、書き留めた文を捨てる
func (h Held) DropOld() { agentio.DropHeldTexts(h.Dir, heldFor) }

// File は、会話 session について、名前の終わりが suffix の書き留めを置くファイル（書き留めないなら空）
func (h Held) File(session, suffix string) string {
	name := HeldFile(session)
	if name == "" || h.Dir == "" {
		return ""
	}
	return filepath.Join(h.Dir, name+suffix)
}
