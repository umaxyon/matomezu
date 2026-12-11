package ptyrun

import (
	"slices"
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
	EventOther   Event = "other"   // ターンの様子を変えない（ツールの前など）
	// EventCompacted は、会話のコンパクトが済んだ（ターンの様子は変えない。Gate.Compactions を数える）
	EventCompacted Event = "compacted"
)

// Quiet は、利用者が最後にキーを押してから、貼り付けるまでに置く間
const Quiet = time.Second

// Gate は、頼まれた文をCLIプロンプトに打ってよいかを決める覚え
type Gate struct {
	Phase   Phase
	Session string    // フックが知らせた、今の会話のセッション id
	Fresh   bool      // 会話を空にした（次に打った文で新しい会話が始まる。フックが知らせるまで、どの会話あての頼みも打ってよい）
	Clears  []string  // 会話を空にするコマンド（利用者がこれを送ったら Fresh）
	Draft   Draft     // 利用者のキー入力から見た下書き
	LastKey time.Time // 利用者が最後にキーを押した時
	Away    bool      // 利用者の端末からフォーカスが外れている（端末がフォーカスの知らせを送ったときだけ分かる）
	Turns   int       // 話しかけのフック（EventTurn）が知らせた数（打った文でターンが始まったかを、増えたかで見る）
	// Compactions は、会話のコンパクトが済んだ知らせ（EventCompacted）の数（打った会話のコンパクトのコマンドが済んだかを、増えたかで見る）
	Compactions int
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
		g.Session, g.Fresh = session, false
	}
	switch event {
	case EventTurn:
		g.Turns++
	case EventCompacted:
		g.Compactions++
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

// Noticed は、AI のプログラムが書いた端末の知らせの出来事 event を覚え、その知らせを利用者の端末へ書くか（フォーカスが外れているときだけ書く）を返す
func (g *Gate) Noticed(event Event) bool {
	g.Note(event, "")
	return g.Away
}

// Keys は、利用者の端末から読んだバイト b を、時刻 now に受けたとして覚える。
// 許可を求めている間のキーは、その問いへの答えなので、下書きに数えない（数字のキーで答えると、送るか消すまで下書きがあると見てしまう）。
// 答えるキーを読んだら問いは閉じたと見て、ターンが動いているに戻す（そのあとのキーは、また下書きに数える）
func (g *Gate) Keys(b []byte, now time.Time) {
	if g.Phase == PhaseAsking {
		if g.Draft.Aside(b) {
			g.Phase = PhaseBusy
		}
	} else {
		g.Draft.Feed(b)
	}
	if g.Draft.Keyed() {
		g.LastKey = now
	}
	switch g.Draft.focus {
	case 'I':
		g.Away = false
	case 'O':
		g.Away = true
	}
	if g.Draft.Sent() {
		// 送った物が会話を新しくするコマンドだと、フックは次の発言まで来ない。次のフックが知らせるまで、どの会話かを分からないと見る
		// （ふつうの発言なら、すぐ話しかけのフックが戻す）。会話を空にするコマンドと分かれば、新しい会話に打ってよい
		g.Session = ""
		if slices.Contains(g.Clears, strings.TrimSpace(g.Draft.SentText())) {
			g.Fresh = true
		}
	}
}

// Check は、時刻 now に、セッション session の会話へ文を打ってよいか
func (g *Gate) Check(session string, now time.Time) Verdict {
	if g.Session != "" && session != "" && g.Session != session {
		return VerdictAbsent
	}
	if (g.Session == "" && !g.Fresh) || !g.free(now) {
		return VerdictWait
	}
	return VerdictType
}

// Cleared は、会話を空にするコマンドを打ったと覚える（新しい会話のセッション id は、次に打った文でフックが知らせる）
func (g *Gate) Cleared() {
	g.Session, g.Fresh = "", true
}

// free は、時刻 now に、入力を待っていて、下書きが無く、利用者のキーが止んでいるか
func (g *Gate) free(now time.Time) bool {
	return g.Phase == PhaseIdle && !g.Draft.Dirty() && now.Sub(g.LastKey) >= Quiet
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
