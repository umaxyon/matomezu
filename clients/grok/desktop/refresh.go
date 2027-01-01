package desktop

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"net/http"
	"runtime"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// Refresh は、外から頼めるリフレッシュのやり方
type Refresh string

const (
	RefreshClear   Refresh = aiwire.RefreshClear
	RefreshCompact Refresh = aiwire.RefreshCompact
)

// provenRefreshes は、外から頼めるリフレッシュのやり方と、それを頼める OS と版
var provenRefreshes = []struct {
	how Refresh
	on  provenOn
}{
	{RefreshClear, provenOn{"windows": {3, 36, 4}, "darwin": {3, 37, 9}}},
	{RefreshCompact, provenOn{"windows": {3, 36, 4}, "darwin": {3, 36, 4}}},
}

// ErrNoRefresh は、外から頼めるやり方を 1 つも確かめていない OS か版のアプリである事
var ErrNoRefresh = errors.New("this app is not known to take a request to clear or compact")

// CanRefresh は、会話 session に外から頼めるやり方を返す（確かめた OS と版のアプリで、daemon が会話を答えるときだけ。無ければその理由）
func (d Daemon) CanRefresh(ctx context.Context, home, session string) ([]Refresh, error) {
	can, err := KnownRefreshes(home)
	if err != nil {
		return nil, err
	}
	if _, err := d.session(ctx, session); err != nil {
		return nil, err
	}
	return can, nil
}

// KnownRefreshes は、確かめた OS と版のアプリで、どの会話にも外から頼めるやり方（無ければ ErrNoRefresh）
func KnownRefreshes(home string) ([]Refresh, error) {
	can := refreshesOf(runtime.GOOS, daemonVersion(home))
	if len(can) == 0 {
		return nil, ErrNoRefresh
	}
	return can, nil
}

func refreshesOf(system, version string) []Refresh {
	var can []Refresh
	for _, r := range provenRefreshes {
		if r.on.has(system, version) {
			can = append(can, r.how)
		}
	}
	return can
}

// RefreshWaits は、頼みが済むのを待つ間隔と上限
type RefreshWaits struct {
	Interval time.Duration // 会話の様子を見る間隔と、切れた流れにつなぎ直すまでの間
	Grace    time.Duration // 頼みのターンが始まらないまま会話が止まっているか、会話を読めないままのとき、失敗と見るまでの間
	Most     time.Duration // 頼みのターンが始まってから済むまでの上限（前のターンが動いている間は数えない）
}

// DefaultRefreshWaits は、RefreshWaits の既定
var DefaultRefreshWaits = RefreshWaits{Interval: 2 * time.Second, Grace: 30 * time.Second, Most: 5 * time.Minute}

// ErrShortened は、daemon が会話を要約できず、代わりに機械的に短く切り詰めた事（daemon はターンの成功として終える）
var ErrShortened = errors.New("the conversation was cut short instead of summarized")

// ErrOthersMessage は、クリアの前に動く文がほかにあり、一緒に消さないようにクリアをやめた事
var ErrOthersMessage = errors.New("another message is ahead of the clear, and clearing would erase it")

// ErrNotCleared は、クリアのあとの文のターンは始まったのに、会話の履歴が空にならなかった事
var ErrNotCleared = errors.New("the turn started without clearing the conversation")

const (
	turnCompleted  = "AGENT_HOST_TURN_OUTCOME_COMPLETED"
	historyRewrite = "AGENT_HOST_HISTORY_CHANGE_CAUSE_REWRITE"
)

// askedTurn は、頼みのターンの様子
type askedTurn interface {
	// see は、出来事 e を様子に足し、頼みの結果が分かったら done を真にして返す
	see(e daemonEvent) (done bool, result error)
	// begun は、頼みのターンが始まったか
	begun() bool
}

// compactTurn は、会話のコンパクトを頼んだターン id の様子
type compactTurn struct {
	id      string
	started bool
	summary *summaryCompleted
}

func (t *compactTurn) begun() bool { return t.started }

// see は、ターンが終わったら結果を返す（ほかのターンの要約は数えない）
func (t *compactTurn) see(e daemonEvent) (done bool, result error) {
	switch {
	case e.TurnStarted != nil:
		t.started = e.TurnStarted.TurnID == t.id
	case e.Update != nil && e.Update.SummaryCompleted != nil && t.started:
		t.summary = e.Update.SummaryCompleted
	case e.TurnSettled != nil && e.TurnSettled.TurnID == t.id:
		switch {
		case e.TurnSettled.Outcome != turnCompleted:
			return true, fmt.Errorf("the turn ended with %s", e.TurnSettled.Outcome)
		case t.summary == nil:
			return true, errors.New("the turn ended without a summary")
		case t.summary.Fallback:
			return true, ErrShortened
		case t.summary.Failed:
			return true, errors.New("the summary failed")
		}
		return true, nil
	}
	return false, nil
}

// clearTurn は、会話のクリアのあとの文を送ったターン id の様子
type clearTurn struct {
	id       string
	started  bool
	behind   bool                 // 先にほかのターンが始まり、まだ取り下げていない
	withdraw func() (bool, error) // まだ始まっていないこのターンを取り下げ、取り下げたか（偽なら、もう始まっていた）を返す
}

func (t *clearTurn) begun() bool { return t.started }

// see は、履歴がこのターンのために置き換わったら、空になったと見る（daemon は、ターンを始める直前に置き換える。ターンの終わりは待たない）。
// 先にほかのターンが始まったら、そのやり取りが一緒に消えないように取り下げる（取り下げを頼めなければ、出来事が来るたびに頼み直す）
func (t *clearTurn) see(e daemonEvent) (done bool, result error) {
	switch {
	case e.History != nil && e.History.Cause == historyRewrite && e.History.TurnID == t.id:
		return true, nil
	case e.History != nil && t.started:
		return true, ErrNotCleared
	case e.TurnStarted != nil && e.TurnStarted.TurnID == t.id:
		t.started, t.behind = true, false
	case e.TurnStarted != nil && !t.started:
		t.behind = true
	case e.TurnSettled != nil && e.TurnSettled.TurnID == t.id && t.started:
		return true, fmt.Errorf("%w: it ended with %s", ErrNotCleared, e.TurnSettled.Outcome)
	case e.TurnSettled != nil && e.TurnSettled.TurnID == t.id:
		return true, fmt.Errorf("the turn ended with %s before it started", e.TurnSettled.Outcome)
	}
	if t.behind {
		withdrawn, err := t.withdraw()
		if withdrawn {
			return true, ErrOthersMessage
		}
		t.behind = err != nil
	}
	return false, nil
}

// Compact は、会話 session のコンパクトを頼み、済むまで待つ（切り詰められたら ErrShortened）。
// 会話が動いていれば、daemon がそのターンのあとで始める
func (d Daemon) Compact(ctx context.Context, session string, waits RefreshWaits) error {
	before, err := d.sessionSoon(ctx, session, waits)
	if err != nil {
		return err
	}
	action := map[string]any{"action": map[string]any{"summarizeAction": struct{}{}}}
	return d.ask(ctx, session, before, "", action, waits, func(id string) askedTurn { return &compactTurn{id: id} })
}

// Clear は、会話 session の履歴を空にし、同じ会話のまま文 text から始めるよう頼み、空になるまで待つ。
// 会話が動いていれば、daemon がそのターンのあとで始める。ほかの文が先に動くなら、消さないようにやめる（ErrOthersMessage）。
// decoration は文のターンの設定（コンパクトには添えない。要約だけのターンでは要らず、送ると会話の前の設定が置き換わる）
func (d Daemon) Clear(ctx context.Context, session, text string, decoration TurnDecoration, waits RefreshWaits) error {
	before, err := d.sessionSoon(ctx, session, waits) // 並んだターンを数える前に読む（数えたあとに始まったターンを、出来事で見落とさない）
	if err != nil {
		return err
	}
	waiting, err := d.queuedTurns(ctx, session, waits)
	if err != nil {
		return err
	}
	if len(waiting) > 0 {
		return ErrOthersMessage
	}
	message := newMessageID()
	action := userMessage(message, text, decoration)
	// 空の履歴に置き換える。ほかの項目（baseHistoryKnownTurns など）を添えると、置き換えを黙って飛ばすことや、作業のファイルを戻すことがある
	action["baseHistory"] = struct{}{}
	var turn *clearTurn
	err = d.ask(ctx, session, before, message, action, waits, func(id string) askedTurn {
		turn = &clearTurn{id: id, withdraw: func() (bool, error) { return d.cancelQueued(ctx, session, id, waits) }}
		return turn
	})
	if err != nil && turn != nil && !turn.started {
		// 失敗と伝えたあとで、遅れて空にしない
		if withdrawn, _ := turn.withdraw(); withdrawn && turn.behind {
			return ErrOthersMessage
		}
	}
	return err
}

// refusedBy は、失敗 err が、daemon が頼みを受けずに断った物か（時間切れ・取りやめ・daemon の中の失敗は、受けたあとにも来る）
func refusedBy(err error) bool {
	var e *DaemonError
	return errors.As(err, &e) && e.Status < http.StatusInternalServerError && e.Status != http.StatusRequestTimeout && e.Status != statusCanceled
}

// statusCanceled は、daemon が取りやめ（canceled）に使う HTTP の状態
const statusCanceled = 499

// unansweredTurn は、送った文 message の答えを受け取れずに err で失敗したとき、その文のターンの id を、並びと、送る前の出来事 after より後の出来事から探す（見つからなければ空）。
// daemon が遅れて受けることがあるので、しばらく探す。探し終えたあとで受けた文は見つからず、失敗と伝えたあとで会話が空になる
func (d Daemon) unansweredTurn(ctx context.Context, session, after, message string, err error, waits RefreshWaits) string {
	if refusedBy(err) {
		return ""
	}
	waits.Grace /= 3 // 探す長さ。daemon が黙っていても探し直せるように、1 回の呼び出しはさらにその 3 分の 1 であきらめる
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), waits.Grace)
	defer cancel()
	events, cuts := make(chan daemonEvent), make(chan error)
	following := false
	look := time.NewTimer(0)
	defer look.Stop()
	started := "" // 最後に始まったターン（文の出来事には、ターンの id が無い）
	for {
		select {
		case <-ctx.Done():
			return ""
		case <-cuts:
		case e := <-events:
			if e.TurnStarted != nil {
				started = e.TurnStarted.TurnID
			}
			if e.Update != nil && e.Update.UserMessageAppended != nil && e.Update.UserMessageAppended.UserMessage.MessageID == message && started != "" {
				return started
			}
		case <-look.C:
			turns, _ := d.queuedTurns(ctx, session, waits)
			for _, t := range turns {
				if t.Action.UserMessageAction.UserMessage.MessageID == message {
					return t.TurnID
				}
			}
			// 何も届いていない、止まったままの会話にはつながない（follow の、残っている goal）
			if now, err := d.sessionSoon(ctx, session, waits); !following && err == nil && (now.Status != sessionIdle || now.LastEventID != after) {
				following = true
				go d.followAgain(ctx, session, after, waits.Interval, events, cuts)
			}
			look.Reset(waits.Interval)
		}
	}
}

// newMessageID は、送る文の新しい id（uuid の版 4。アプリの文の id と同じ形）
func newMessageID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6], b[8] = b[6]&0x0f|0x40, b[8]&0x3f|0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
}

// ask は、会話 session に action を送り、turn が見る頼みのターンの結果を待つ。before は送る前の会話の様子で、そのあとの出来事を turn に見せる。
// message は action の文の id（文でなければ空）。送った答えが届かなくても、その文を daemon が受けていれば、届いたときと同じに待つ
func (d Daemon) ask(ctx context.Context, session string, before daemonSession, message string, action map[string]any, waits RefreshWaits, turn func(id string) askedTurn) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	send, sent := context.WithTimeout(ctx, waits.Grace)
	defer sent()
	id, err := d.send(send, before, action)
	if err != nil && message != "" {
		id = d.unansweredTurn(ctx, session, before.LastEventID, message, err, waits)
	}
	if id == "" {
		return err
	}
	events, cuts := make(chan daemonEvent), make(chan error)
	go d.followAgain(ctx, session, before.LastEventID, waits.Interval, events, cuts)
	return d.waitAsked(ctx, session, turn(id), events, cuts, waits)
}

// followAgain は、会話の出来事を events に送り続ける。切れたら、その理由を cuts に送り、最後に受けた出来事のあとからつなぎ直す
func (d Daemon) followAgain(ctx context.Context, session, after string, again time.Duration, events chan<- daemonEvent, cuts chan<- error) {
	for ctx.Err() == nil {
		err := d.follow(ctx, session, after, func(e daemonEvent) bool {
			select {
			case events <- e:
			case <-ctx.Done():
				return false
			}
			if e.ID != "" {
				after = e.ID
			}
			return true
		})
		select {
		case <-ctx.Done():
			return
		case cuts <- err:
		}
		select {
		case <-ctx.Done():
		case <-time.After(again):
		}
	}
}

func (d Daemon) waitAsked(ctx context.Context, session string, turn askedTurn, events <-chan daemonEvent, cuts <-chan error, waits RefreshWaits) error {
	most := time.NewTimer(waits.Most)
	most.Stop()
	defer most.Stop()
	look := time.NewTimer(waits.Interval)
	defer look.Stop()
	looked := make(chan error, 1) // 会話が動いていれば nil
	moved := time.Now()           // 会話が動いていたか、出来事が来た、最後の時刻
	var cut error                 // 出来事の流れが最後に切れた理由
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-most.C:
			return errors.Join(errors.New("the request did not end in time"), cut)
		case e := <-events:
			moved, cut = time.Now(), nil
			was := turn.begun()
			if done, result := turn.see(e); done {
				return result
			}
			if turn.begun() && !was {
				most.Reset(waits.Most)
			}
		case cut = <-cuts:
			if Unsupported(cut) {
				return cut
			}
		case <-look.C:
			// 読むのが遅れても出来事を受け続けるように、別の goroutine で読む
			go func() {
				now, err := d.sessionSoon(ctx, session, waits)
				if err == nil && now.Status == sessionIdle {
					err = errors.New("the conversation is idle")
				}
				looked <- err
			}()
		case still := <-looked:
			if still == nil {
				moved = time.Now()
			} else if time.Since(moved) >= waits.Grace {
				return errors.Join(errors.New("the conversation stopped without starting the request"), still, cut)
			}
			look.Reset(waits.Interval)
		}
	}
}

// sessionSoon は、会話 session の様子を読む（1 度の遅れで失敗と見ないように、waits.Grace より早くあきらめる）
func (d Daemon) sessionSoon(ctx context.Context, session string, waits RefreshWaits) (daemonSession, error) {
	ctx, cancel := context.WithTimeout(ctx, waits.Grace/3)
	defer cancel()
	return d.session(ctx, session)
}

// queuedTurn は、まだ始まらずに並んでいるターン（利用者の文でないターンでは、文の id は空）
type queuedTurn struct {
	TurnID string `json:"turnId"`
	Action struct {
		UserMessageAction struct {
			UserMessage struct {
				MessageID string `json:"messageId"`
			} `json:"userMessage"`
		} `json:"userMessageAction"`
	} `json:"action"`
}

// queuedTurns は、会話 session で、まだ始まらずに並んでいるターン
func (d Daemon) queuedTurns(ctx context.Context, session string, waits RefreshWaits) ([]queuedTurn, error) {
	ctx, cancel := context.WithTimeout(ctx, waits.Grace/3)
	defer cancel()
	var list struct {
		Turns []queuedTurn `json:"turns"`
	}
	err := d.call(ctx, "ListQueuedTurns", map[string]string{"sessionId": session}, &list)
	return list.Turns, err
}

// cancelQueued は、会話 session の、まだ始まっていないターン turn を取り下げ、取り下げたか（偽なら、もう始まっていた）を返す。ctx が切れたあとでも頼む
func (d Daemon) cancelQueued(ctx context.Context, session, turn string, waits RefreshWaits) (bool, error) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), waits.Grace/3)
	defer cancel()
	var reply struct {
		Cancelled bool `json:"cancelled"`
	}
	err := d.call(ctx, "CancelQueuedTurn", map[string]string{"sessionId": session, "turnId": turn}, &reply)
	return reply.Cancelled, err
}
