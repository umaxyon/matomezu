package ptyrun

import (
	"strings"
	"time"
)

// Phase は、AI のプログラムのフックが知らせた、今のターンの様子
type Phase string

const (
	PhaseUnknown Phase = ""       // まだフックの知らせが無い
	PhaseIdle    Phase = "idle"   // 入力を待っている（ターンが終わった・割り込まれた）
	PhaseBusy    Phase = "busy"   // ターンが動いている
	PhaseAsking  Phase = "asking" // 利用者に許可を求めている
)

// Event は、フックが知らせる出来事（AI のプログラムのフックの名前から、clients/<AI の名前> が読み替える）
type Event string

const (
	EventSession Event = "session" // セッションが始まった（ターンの様子は変えない）
	EventTurn    Event = "turn"    // 入力を受けてターンが始まった
	EventTool    Event = "tool"    // ツールを使った（許可の問いが済んだ）
	EventAsk     Event = "ask"     // 利用者に許可を求めた
	EventIdle    Event = "idle"    // ターンが終わった・割り込まれた
	EventOther   Event = "other"   // ターンの様子を変えない（コンテキストの圧縮など）
)

// Quiet は、利用者が最後にキーを押してから、貼り付けるまでに置く間
const Quiet = time.Second

// Gate は、頼まれた文をCLIプロンプトに打ってよいかを決める覚え
type Gate struct {
	Phase   Phase
	Session string    // フックが知らせた、今の会話のセッション id
	Draft   Draft     // 利用者のキー入力から見た下書き
	LastKey time.Time // 利用者が最後にキーを押した時
}

// Verdict は、打ってよいかの答え
type Verdict string

const (
	VerdictType   Verdict = "type"   // 打ってよい
	VerdictWait   Verdict = "wait"   // 今は打てない（あとで頼み直す）
	VerdictAbsent Verdict = "absent" // その会話はここに無い
)

// Note は、フックの知らせ（出来事 event・セッション id session）を覚える
func (g *Gate) Note(event Event, session string) {
	if session != "" {
		g.Session = session
	}
	switch event {
	case EventTurn, EventTool:
		g.Phase = PhaseBusy
	case EventAsk:
		g.Phase = PhaseAsking
	case EventIdle:
		g.Phase = PhaseIdle
	}
}

// Keys は、利用者の端末から読んだバイト b を、時刻 now に受けたとして覚える
func (g *Gate) Keys(b []byte, now time.Time) {
	g.Draft.Feed(b)
	if g.Draft.Keyed() {
		g.LastKey = now
	}
	if g.Draft.Sent() {
		// 送った物が会話を新しくするコマンド（/new など）だと、フックは次の発言まで来ない。
		// 次のフックが知らせるまで、どの会話かを分からないと見る（ふつうの発言なら、すぐ話しかけのフックが戻す）
		g.Session = ""
	}
}

// Check は、時刻 now に、セッション session の会話へ文を打ってよいか
func (g *Gate) Check(session string, now time.Time) Verdict {
	if g.Session != "" && session != "" && g.Session != session {
		return VerdictAbsent
	}
	if g.Phase != PhaseIdle || g.Session == "" || g.Draft.Dirty() || now.Sub(g.LastKey) < Quiet {
		return VerdictWait
	}
	return VerdictType
}

// pasteText は、貼り付ける文 text から、キーとして効いてしまう物を除く。
// 文はほかのホストの AI からも届くので、ESC（貼り付けの終わりの列を含む）と、改行・タブのほかの制御文字を除き、改行は \n にそろえる
func pasteText(text string) string {
	text = strings.ReplaceAll(text, "\r\n", "\n")
	return strings.Map(func(r rune) rune {
		switch {
		case r == '\r':
			return '\n'
		case r == '\n' || r == '\t':
			return r
		case r < 0x20 || r == 0x7f || (r >= 0x80 && r < 0xa0):
			return -1
		}
		return r
	}, text)
}
