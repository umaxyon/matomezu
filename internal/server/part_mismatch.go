package server

// AI ごとの部品が、それを動かす matomezu（PATH の matomezu）より新しいとき: 部品と本体は別々に配られ、PATH に別の古い matomezu があると、
// 新しい部品の行を古い本体が動かす。本体は、部品が呼ぶコマンドの知らない引数を読み飛ばして動く（新しい働きは効かない）か、
// 読めない行（知らないサブコマンドなど）で落ちる。どちらも、原因の部品と直し方を AI に伝え、AI が利用者に伝えて直せるようにする。
// 話しかけのフックが talked に partMismatch を添え、常駐はセッションごとに 1 度だけ AI に伝える文を返す（参加していない会話にも。MCP が落ちた会話は参加できない）。
// 覚えは常駐だけが持つ記録で、常駐を起動し直すと消える。常駐に届かないときと、読めない行で落ちたフックは、フックがその場で同じ文を出す

import (
	"fmt"
	"strings"
)

// PartMismatch は、AI ごとの部品が、それを動かす matomezu より新しい事の中身（talked の partMismatch）
type PartMismatch struct {
	Program     string `json:"program"`               // 部品を入れた AI のプログラムの名前（Claude Code など）
	PartVersion string `json:"partVersion,omitempty"` // 部品の版（読めなければ空）
	Exe         string `json:"exe"`                   // 部品の行を動かした matomezu の実行ファイル
	Version     string `json:"version"`               // その matomezu の版
	Dev         bool   `json:"dev,omitempty"`         // その matomezu が開発用の物（matomezu update で上げられない）
	Remove      string `json:"remove"`                // 部品を外すコマンド
	Failed      string `json:"failed,omitempty"`      // その matomezu が動かせなかった部品の行（読み飛ばして動いたなら空）
}

// key は、同じ食い違いを 2 度伝えないための覚え
func (m PartMismatch) key() string {
	return strings.Join([]string{m.Program, m.PartVersion, m.Exe, m.Version, m.Failed}, "\x00")
}

// Text は、AI に伝える文（AI が利用者に、利用者の言語で伝え、直し方を示す）
func (m PartMismatch) Text() string {
	part := "the matomezu plugin of " + m.Program
	if m.PartVersion != "" {
		part += " (version " + m.PartVersion + ")"
	}
	self := fmt.Sprintf("the matomezu that runs it (%s, version %s)", m.Exe, m.Version)
	what := fmt.Sprintf(noticeHead+"%s is newer than %s, so some of matomezu's features do not work.", part, self)
	if m.Failed != "" {
		what = fmt.Sprintf(noticeHead+"%s is newer than %s, and that matomezu could not run `%s`, so matomezu does not work in this conversation.", part, self, m.Failed)
	}
	update := fmt.Sprintf("update that matomezu (`%s update`)", m.Exe)
	if m.Dev {
		update = "build that matomezu again from its repository"
	}
	return what + " Tell the user, in the user's language, what happened and how to fix it: " + update + ", or remove the plugin (`" + m.Remove + "`)."
}

// NotePartMismatch は、会話のセッション session の部品が、それを動かす matomezu より新しいと届いたとき、
// userTalked（利用者が話しかけたターン）で、その食い違いをまだ伝えていなければ、AI に伝える文を返す（ほかは空）
func (h *Hub) NotePartMismatch(session string, m PartMismatch, userTalked bool) string {
	if session == "" || !userTalked {
		return ""
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.partMismatchTold[session] == m.key() {
		return ""
	}
	if h.partMismatchTold == nil {
		h.partMismatchTold = map[string]string{}
	}
	if len(h.partMismatchTold) >= partMismatchSessions {
		clear(h.partMismatchTold)
	}
	h.partMismatchTold[session] = m.key()
	return m.Text()
}

// partMismatchSessions は、伝えたセッションを覚える数の上限（超えたら忘れ直す。忘れたセッションには、もう 1 度伝える）
const partMismatchSessions = 256
