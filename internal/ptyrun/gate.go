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
	Session string   // フックが知らせた、今の会話のセッション id
	Fresh   bool     // 会話を空にした（次に打った文で新しい会話が始まる。フックが知らせるまで、どの会話あての頼みも打ってよい）
	Clears  []string // 会話を空にするコマンド（利用者がこれを送ったら Fresh）
	Keeps   []string // 会話を替えないコマンド（利用者がこれを送っても Session を忘れない。開いた画面は Screen で閉じたのを見る）
	Screen  Screen   // 利用者の端末に出ている画面から見た、CLIプロンプトの様子
	// KeepOpen は、会話を替えないコマンドを送ったあと、画面が CLIプロンプトに戻るまで（選ぶキーはそのコマンドが開いた画面に効くと見る）
	KeepOpen bool
	// closing は、KeepOpen の間に閉じるキー（Esc・Ctrl+C）を押してから、画面が CLIプロンプトに戻るか、次のキーを押すまで
	closing bool
	Draft   Draft     // 利用者のキー入力から見た下書き
	LastKey time.Time // 利用者が最後にキーを押した時
	Away    bool      // 利用者の端末からフォーカスが外れている（端末がフォーカスの知らせを送ったときだけ分かる）
	Turns   int       // 話しかけのフック（EventTurn）が知らせた数（打った文でターンが始まったかを、増えたかで見る）
	// Works は、ターンが動いていると分かるフック（許可の問い・ツール・会話の id を添えた、ほかの出来事）が知らせた数（打った文が届いていたかを、増えたかで見る。
	// 会話の id の無い EventOther は、Codex・Muse の MCP の起動でも来るので数えない）
	Works int
	// heard は、フックが知らせたターンの id（新しい物が後ろ。heardMost まで。サブエージェントのターンも混ざるので、最後の 1 つでは足りない）
	heard []string
	// unnamed は、ターンの id を添えない話しかけのフックがあった（ターンの id を知らない古い本体のフックなど。どのターンを聞いたかを言えない）
	unnamed bool
	// Compactions は、会話のコンパクトが済んだ知らせ（EventCompacted）の数（打った会話のコンパクトのコマンドが済んだかを、増えたかで見る）
	Compactions int
	// InterruptIdles は、中の AI のプログラムが、割り込まれたターンの終わりにフックを出さない（Options.InterruptIdles）
	InterruptIdles bool
	// ManyConversations は、中の AI のプログラムが、いくつもの会話を同時に動かす（Options.ManyConversations）
	ManyConversations bool
	// sessions は、ManyConversations のとき、フックが知らせた会話のセッション id（2 つ以上なら、前に出ていない会話のフックも来る）
	sessions map[string]bool
	// Compacting は、頼まれて会話のコンパクトのコマンドを打ってから、済むのを待ち終えるまで（利用者が会話を替えたあとに済むことがある）
	Compacting bool
	// left は、ManyConversations のとき、会話を替えるか分からない文を送る前に、前に出て入力を待っていた会話のセッション id（Session が空の間だけ入る。ほかのキーで会話が分からなくなれば空）
	left string
	// interrupted は、InterruptIdles のとき、ターンが動いている間に割り込むキー（Esc・Ctrl+C）を押した（そのときの会話のセッション id。押していなければ nil）
	interrupted *string
}

// Screen は、利用者の端末に出ている画面から見た、CLIプロンプトの様子
type Screen string

const (
	ScreenUnread Screen = ""       // 画面を写していない（キーとフックだけで決める）
	ScreenPrompt Screen = "prompt" // 空の CLIプロンプトが出ていて、ほかの画面は開いていない
	ScreenOther  Screen = "other"  // CLIプロンプトに文字がある・ほかの画面が開いている
)

// Verdict は、打ってよいかの答え
type Verdict string

const (
	VerdictType   Verdict = "type"   // 打ってよい
	VerdictWait   Verdict = "wait"   // 今は打てない（あとで頼み直す）
	VerdictAbsent Verdict = "absent" // その会話はここに無い
	VerdictGiveUp Verdict = "giveup" // 待つのをやめる
)

// Note は、フックの知らせ（出来事 event・セッション id session）を覚える
func (g *Gate) Note(event Event, session string) {
	if g.behind(event, session) {
		return
	}
	if g.ManyConversations && event == EventSession && session != "" && session != g.Session {
		g.Phase = PhaseIdle // 前の会話のターンが裏で続いていても、前に出た会話は入力を待っている
	}
	if session != "" {
		g.Session, g.Fresh, g.left = session, false, ""
	}
	switch event {
	case EventTurn:
		g.Turns++
	case EventAsk, EventTool:
		g.Works++
	case EventOther:
		if session != "" {
			g.Works++
		}
	case EventCompacted:
		g.Compactions++
	}
	switch event {
	case EventTurn, EventTool, EventIdle:
		g.interrupted = nil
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

// behind は、ManyConversations のとき、出来事 event のフックを出した会話 session が、前に出ていると言えないか。
// 前に出たと分かるのは、セッションの始まりと、利用者の入力（打った文も）で始まったターンだけ。知らせた会話がまだ 1 つなら、それが前に出ている。
// 入力を待っていた会話のコンパクトは、利用者が送った文で始まる（途中まで打って候補から選んだときなど）ので、left の会話のコンパクトが済んだら、それが前に出ている
func (g *Gate) behind(event Event, session string) bool {
	if !g.ManyConversations || session == "" {
		return false
	}
	if g.sessions == nil {
		g.sessions = map[string]bool{}
	}
	g.sessions[session] = true
	if event == EventCompacted && session == g.left {
		return false
	}
	return event != EventSession && event != EventTurn && session != g.Session && len(g.sessions) > 1
}

// heardMost は、覚えておくターンの id の数
const heardMost = 1000

// NoteTurn は、フックの出来事 event がターン turn（空なら、フックが添えなかった）の物だったと覚える
func (g *Gate) NoteTurn(event Event, turn string) {
	switch {
	case turn == "":
		g.unnamed = g.unnamed || event == EventTurn
	case !slices.Contains(g.heard, turn):
		g.heard = append(g.heard, turn)
		if len(g.heard) > heardMost {
			g.heard = g.heard[1:]
		}
	}
}

// Missed は、ターン turn のフックを 1 つも聞いていないと言えるか
func (g *Gate) Missed(turn string) bool {
	return turn != "" && !g.unnamed && !slices.Contains(g.heard, turn)
}

// Unheard は、中のフックの知らせがまだ無く、会話を空にもしていないか（どの会話が開いているか分からない）
func (g *Gate) Unheard() bool {
	return g.Session == "" && g.Phase == PhaseUnknown && !g.Fresh
}

// Reopened は、AI のプログラムが前の会話 session を開き直して起動したと覚える（まだ Unheard のときだけ。ターンは動いていないので、入力を待っている）
func (g *Gate) Reopened(session string) {
	if session != "" && g.Unheard() {
		g.Session, g.Phase = session, PhaseIdle
	}
}

// Noticed は、AI のプログラムが書いた端末の知らせの出来事 event を覚え、その知らせを利用者の端末へ書くか（フォーカスが外れているときだけ書く）を返す
func (g *Gate) Noticed(event Event) bool {
	g.Note(event, "")
	return g.Away
}

// Shown は、利用者の端末に出ている画面から見た CLIプロンプトの様子 screen を覚える。
// 空の CLIプロンプトに戻ったら、会話を替えないコマンドが開いた画面は閉じた（その画面に打ったキーは、下書きに残っていない）
// InterruptIdles のとき、割り込むキーのあとで空の CLIプロンプトに戻ったら、ターンは終わった（割り込む前の会話のまま）
func (g *Gate) Shown(screen Screen) {
	g.Screen = screen
	if screen == ScreenPrompt && g.interrupted != nil && g.Phase == PhaseBusy {
		g.Phase = PhaseIdle
		if g.Session == "" {
			g.Session = *g.interrupted
		}
		g.interrupted = nil
	}
	if screen == ScreenPrompt && g.closing {
		g.Draft.Emptied()
	}
	if screen != ScreenOther {
		g.KeepOpen, g.closing = false, false
	}
}

// Keys は、利用者の端末から読んだバイト b を、時刻 now に受けたとして覚える。
// 許可を求めている間のキーは、その問いへの答えなので、下書きに数えない（数字のキーで答えると、送るか消すまで下書きがあると見てしまう）。
// 答えるキーを読んだら問いは閉じたと見て、ターンが動いているに戻す（そのあとのキーは、また下書きに数える）。
// 会話を替えないコマンドが開いた画面の間は、選ぶキー（矢印・Enter・Esc・PageUp など）では会話を忘れない。Esc・Ctrl+C でその画面は閉じたと見る。
// 許可の問いに答えるキーだったかを返す（許した・断ったは分からない）
func (g *Gate) Keys(b []byte, now time.Time) (answered bool) {
	if g.Phase == PhaseAsking {
		if g.Draft.Aside(b) {
			g.Phase = PhaseBusy
			answered = true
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
	opened := g.KeepOpen
	if g.Draft.Closed() {
		g.closing = (g.closing || opened) && (b[len(b)-1] == 0x1b || b[len(b)-1] == 0x03)
		g.KeepOpen = false
		if g.InterruptIdles && g.Phase == PhaseBusy {
			session := g.Session
			g.interrupted = &session
		}
	} else if g.Draft.Keyed() {
		g.closing = false // 画面が書き直される前に、次の文を打ち始めた
	}
	if g.Draft.Switched() || (g.Draft.Picked() && !opened) {
		// 会話を替える・画面を開くかもしれないキー。次のフックが知らせるまで、どの会話かを分からないと見る
		// （会話を替えないコマンドが開いた画面の中で選ぶ・閉じるキーは除く）
		g.Session, g.left = "", ""
		g.KeepOpen = false
	}
	if !g.Draft.Sent() {
		return
	}
	sent := strings.TrimSpace(g.Draft.SentText())
	switch {
	case g.KeepOpen && sent == "":
		// 開いた画面で選んだ Enter
	case slices.Contains(g.Keeps, sent):
		g.KeepOpen = true
		if g.Screen == ScreenPrompt {
			g.Screen = ScreenOther // 画面が書き直されるまで、CLIプロンプトに戻ったと見ない
		}
	default:
		// 送った物が会話を新しくするコマンドだと、フックは次の発言まで来ない。次のフックが知らせるまで、どの会話かを分からないと見る
		// （ふつうの発言なら、すぐ話しかけのフックが戻す）。会話を空にするコマンドと分かれば、新しい会話に打ってよい
		g.left = ""
		if g.Phase == PhaseIdle && !g.KeepOpen && !g.Compacting { // KeepOpen なら、送ってあったコンパクトがまだ続いているかもしれない
			g.left = g.Session
		}
		g.Session = ""
		g.KeepOpen = false
		if slices.Contains(g.Clears, sent) {
			g.Fresh, g.left = true, ""
		}
	}
	return
}

// Check は、時刻 now に、セッション session の会話へ文を打ってよいか
func (g *Gate) Check(session string, now time.Time) Verdict {
	if g.Session != "" && session != "" && g.Session != session {
		if g.ManyConversations && g.sessions[session] {
			return VerdictGiveUp // 裏で動いている会話。前に戻れば打てるので、無いとは答えない
		}
		return VerdictAbsent
	}
	if (g.Session == "" && !g.Fresh) || !g.free(now) {
		return VerdictWait
	}
	return VerdictType
}

// Cleared は、会話を空にするコマンドを打ったと覚える（新しい会話のセッション id は、次に打った文でフックが知らせる）
func (g *Gate) Cleared() {
	g.Session, g.Fresh, g.left = "", true, ""
}

// free は、時刻 now に、入力を待っていて、CLIプロンプトが空で、利用者のキーが止んでいるか。
// CLIプロンプトが空かは、画面を写していれば画面で（Vim mode のキーは数えられない）、写していなければ下書きで見る
func (g *Gate) free(now time.Time) bool {
	if g.Phase != PhaseIdle || now.Sub(g.LastKey) < Quiet {
		return false
	}
	if g.Screen == ScreenUnread {
		return !g.Draft.Dirty()
	}
	return g.Screen == ScreenPrompt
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
