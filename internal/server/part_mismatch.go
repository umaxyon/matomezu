package server

// AI ごとの部品が、それを動かす matomezu（PATH の matomezu）より新しいとき: 部品と本体は別々に配られ、PATH に別の古い matomezu があると、
// 新しい部品の行を古い本体が動かす。本体は、部品が呼ぶコマンドの知らない引数を読み飛ばして動く（新しい働きは効かない）か、
// 読めない行（知らないサブコマンドなど）で落ちる。どちらも、原因の部品と直し方を AI に伝え、AI が利用者に伝えて直せるようにする。
// 話しかけのフックが talked に partMismatch を添え、常駐はセッションごとに 1 度だけ AI に伝える文を返す（参加していない会話にも。MCP が落ちた会話は参加できない）。
// 覚えは常駐だけが持つ記録で、常駐を起動し直すと消える。常駐に届かないときと、読めない行で落ちたフックは、フックがその場で同じ文を出す（中身と文は aiwire.PartMismatch）

import (
	"strings"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// partMismatchKey は、同じ食い違い m を 2 度伝えないための覚え
func partMismatchKey(m aiwire.PartMismatch) string {
	return strings.Join([]string{m.Program, m.PartVersion, m.Exe, m.Version, m.Failed}, "\x00")
}

// NotePartMismatch は、会話のセッション session の部品が、それを動かす matomezu より新しいと届いたとき、
// userTalked（利用者が話しかけたターン）で、その食い違いをまだ伝えていなければ、AI に伝える文を返す（ほかは空）
func (h *Hub) NotePartMismatch(session string, m aiwire.PartMismatch, userTalked bool) string {
	if session == "" || !userTalked {
		return ""
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.partMismatchTold[session] == partMismatchKey(m) {
		return ""
	}
	if h.partMismatchTold == nil {
		h.partMismatchTold = map[string]string{}
	}
	if len(h.partMismatchTold) >= partMismatchSessions {
		clear(h.partMismatchTold)
	}
	h.partMismatchTold[session] = partMismatchKey(m)
	return m.Text()
}

// partMismatchSessions は、伝えたセッションを覚える数の上限（超えたら忘れ直す。忘れたセッションには、もう 1 度伝える）
const partMismatchSessions = 256
