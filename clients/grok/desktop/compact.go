package desktop

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// CompactWaits は、会話のコンパクトが済むのを待つ間隔と上限
type CompactWaits struct {
	Interval time.Duration // 会話の様子を見る間隔と、切れた流れにつなぎ直すまでの間
	Grace    time.Duration // 頼みのターンが始まらないまま会話が止まっているか、会話を読めないままのとき、失敗と見るまでの間
	Most     time.Duration // 頼みのターンが始まってから済むまでの上限（前のターンが動いている間は数えない）
}

// DefaultCompactWaits は、CompactWaits の既定
var DefaultCompactWaits = CompactWaits{Interval: 2 * time.Second, Grace: 30 * time.Second, Most: 5 * time.Minute}

// ErrShortened は、daemon が会話を要約できず、代わりに機械的に短く切り詰めた事（daemon はターンの成功として終える）
var ErrShortened = errors.New("the conversation was cut short instead of summarized")

const turnCompleted = "AGENT_HOST_TURN_OUTCOME_COMPLETED"

// compactTurn は、頼みのターン id の様子
type compactTurn struct {
	id      string
	started bool
	summary *summaryCompleted
}

// see は、出来事 e を頼みのターンの様子に足し、ターンが終わったら done を真にして、その結果を返す（ほかのターンの要約は数えない）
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

// Compact は、会話 session のコンパクトを頼み、済むまで待つ（切り詰められたら ErrShortened）。
// 会話が動いていれば、daemon がそのターンのあとで始める
func (d Daemon) Compact(ctx context.Context, session string, waits CompactWaits) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	before, err := d.sessionSoon(ctx, session, waits)
	if err != nil {
		return err
	}
	send, sent := context.WithTimeout(ctx, waits.Grace)
	defer sent()
	var reply struct {
		TurnID string `json:"turnId"`
	}
	err = d.call(send, "SendAction", map[string]any{
		"sessionId":      session,
		"action":         map[string]any{"summarizeAction": struct{}{}},
		"requestedModel": before.Model, // 添えないと、会話の今のモデルを継がない
		// アプリの送り方と同じ形。turnOptions を添えないと、会話が覚えている設定が消える。hostFiresTurnHooks が無いと、知らせで始まるターンで stop などのフックが起きない
		"turnOptions": map[string]any{"hostFiresTurnHooks": true},
	}, &reply)
	if err != nil {
		return err
	}
	if reply.TurnID == "" {
		return errors.New("SendAction: no turn id")
	}
	events, cuts := make(chan daemonEvent), make(chan error)
	go d.followAgain(ctx, session, before.LastEventID, waits.Interval, events, cuts)
	return d.waitCompacted(ctx, session, reply.TurnID, events, cuts, waits)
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

func (d Daemon) waitCompacted(ctx context.Context, session, turnID string, events <-chan daemonEvent, cuts <-chan error, waits CompactWaits) error {
	turn := compactTurn{id: turnID}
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
			return errors.Join(errors.New("the summary did not end in time"), cut)
		case e := <-events:
			moved, cut = time.Now(), nil
			was := turn.started
			if done, result := turn.see(e); done {
				return result
			}
			if turn.started && !was {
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
				return errors.Join(errors.New("the conversation stopped without a summary"), still, cut)
			}
			look.Reset(waits.Interval)
		}
	}
}

// sessionSoon は、会話 session の様子を読む（1 度の遅れで失敗と見ないように、waits.Grace より早くあきらめる）
func (d Daemon) sessionSoon(ctx context.Context, session string, waits CompactWaits) (daemonSession, error) {
	ctx, cancel := context.WithTimeout(ctx, waits.Grace/3)
	defer cancel()
	return d.session(ctx, session)
}
