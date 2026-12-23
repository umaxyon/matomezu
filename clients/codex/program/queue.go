package program

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// 共有の常駐でない app-server（デスクトップ版が自分で立てる物など）が持つ会話を、Codex のキューで起こすときの、Codex の事情。
//   - ほかのプロセスの app-server が会話を持っていても、同じ CODEX_HOME で立てた app-server から、キューに積む・見る・取り下げるができる
//   - 会話を持つ app-server は、約 10 秒ごとにキューを見て、会話が待っていれば積まれた文でターンを始める（作業中なら、終わってから 1 つずつ）
//   - 会話が閉じている間に積んだ文は残り、次に開いただけで動き出す。だから、拾われなければ取り下げる
//
// Codex の文書には無い、0.169.0 と 0.180.0-alpha.5 で見た動き

const (
	// queuePickWait は、積んだ文が拾われるのを待つ間
	queuePickWait = 15 * time.Second
	// queueLookEvery は、拾われたかを見る間
	queueLookEvery = 500 * time.Millisecond
	// queueLimit は、立てた app-server を打ち切るまで（起動と、待つ間と、取り下げる分）
	queueLimit = 23 * time.Second
	// queueDeleteTime は、queueLimit のうち、取り下げに残しておく分
	queueDeleteTime = 4 * time.Second
	// turnEndWait は、作業中の会話が待ちに戻るのを待つ間（ターンの終わりのフックは、終わりが会話の記録に書かれる前に来る）
	turnEndWait = 2 * time.Second
	// turnLookEvery は、待ちに戻ったかを見る間
	turnLookEvery = 200 * time.Millisecond
	// turnStaleAfter は、作業中と書かれた会話の記録がこの間動いていなければ、作業中と決めつけずに積んでみる間
	// （ターンの途中で Codex が落ちた会話は、開き直しても、終わりが記録に書かれない）
	turnStaleAfter = 2 * time.Minute
)

// WakeByQueue は、Codex の家 home の会話 thread が待っていれば、キューに決まり文 text を積んで起こす。executable は Codex の実行ファイル。
// 拾われたら Woken。拾われなければ取り下げて Absent（会話が開いていないと見る。キューの無い Codex でも）。会話が作業中なら積まずに Failed。
// 待つ間に会話が動いていたら（ほかの文のターンが始まった・終わった）、開いているので、取り下げても Failed
func WakeByQueue(ctx context.Context, executable, home, thread, text string, diagnostics io.Writer) (agentio.Result, error) {
	rollout := rolloutOf(home, thread)
	if rollout == "" {
		return agentio.Absent, fmt.Errorf("no record of conversation %s in %s", thread, home)
	}
	if !waitTurnEnd(ctx, rollout) && time.Since(recordOf(rollout).at) < turnStaleAfter {
		return agentio.Failed, errors.New("the conversation is working")
	}
	before := recordOf(rollout)
	got := agentio.Absent
	pickBy := time.Now().Add(queueLimit - queueDeleteTime)
	err := withAppServer(appServer{executable: executable, diagnostics: diagnostics, limit: queueLimit, experimental: true}, func(call appServerCall) error {
		if by := time.Now().Add(queuePickWait); by.Before(pickBy) {
			pickBy = by
		}
		var err error
		got, err = wakeByQueue(call, thread, text, pickBy, queueLookEvery)
		return err
	})
	if got == agentio.Absent && (turnRunning(rollout) || recordOf(rollout).size != before.size) {
		return agentio.Failed, err
	}
	return got, err
}

// wakeByQueue は、会話 thread のキューに text を積み、pickBy まで every ごとに見て、拾われなければ取り下げる。
// 前に積んだまま残っている同じ文があれば、新しく積まずにそれを待つ（止められて取り下げられなかった物。会話に 2 つ残さない）
func wakeByQueue(call appServerCall, thread, text string, pickBy time.Time, every time.Duration) (agentio.Result, error) {
	waiting, err := queued(call, thread)
	if err != nil {
		return agentio.Absent, err
	}
	id := ""
	for _, q := range waiting {
		if q.is(text) {
			id = q.ID
		}
	}
	if id == "" {
		result, err := call("thread/queue/add", map[string]any{
			"threadId":            thread,
			"clientUserMessageId": rand.Text(),
			"input":               []map[string]any{{"type": "text", "text": text}},
		})
		if err != nil {
			return agentio.Absent, err
		}
		var added struct {
			Submission queuedSubmission `json:"queuedSubmission"`
		}
		if err := json.Unmarshal(result, &added); err != nil {
			return agentio.Absent, err
		}
		id = added.Submission.ID
	}
	for time.Now().Before(pickBy) {
		time.Sleep(every)
		waiting, err := queued(call, thread)
		if err != nil {
			break // 取り下げの答えで、拾われたかを決める
		}
		if !holds(waiting, id) {
			return agentio.Woken, nil
		}
	}
	result, err := call("thread/queue/delete", map[string]any{"threadId": thread, "queuedSubmissionId": id})
	if err != nil {
		return agentio.Absent, err
	}
	var gone struct {
		Deleted bool `json:"deleted"`
	}
	if err := json.Unmarshal(result, &gone); err != nil {
		return agentio.Absent, err
	}
	if !gone.Deleted {
		return agentio.Woken, nil // 取り下げる前に拾われた
	}
	return agentio.Absent, errors.New("the conversation did not take the queued text (it is not open)")
}

// queuedSubmission は、Codex のキューに積まれた文 1 つ
type queuedSubmission struct {
	ID    string `json:"id"`
	Input []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	} `json:"input"`
}

// is は、文 text だけを積んだ物か
func (q queuedSubmission) is(text string) bool {
	return len(q.Input) == 1 && q.Input[0].Type == "text" && q.Input[0].Text == text
}

func holds(waiting []queuedSubmission, id string) bool {
	for _, q := range waiting {
		if q.ID == id {
			return true
		}
	}
	return false
}

// queued は、会話 thread のキューで待っている物の全部
func queued(call appServerCall, thread string) ([]queuedSubmission, error) {
	var all []queuedSubmission
	params := map[string]any{"threadId": thread}
	for {
		result, err := call("thread/queue/list", params)
		if err != nil {
			return nil, err
		}
		var page struct {
			Data []queuedSubmission `json:"data"`
			Next string             `json:"nextCursor"`
		}
		if err := json.Unmarshal(result, &page); err != nil {
			return nil, err
		}
		all = append(all, page.Data...)
		if page.Next == "" {
			return all, nil
		}
		params["cursor"] = page.Next
	}
}

// rolloutOf は、Codex の家 home の会話 thread の記録（無いか、1 つに決まらなければ空）
func rolloutOf(home, thread string) string {
	if home == "" || !conversationID.MatchString(thread) {
		return ""
	}
	files, _ := filepath.Glob(filepath.Join(home, "sessions", "*", "*", "*", "rollout-*-"+thread+".jsonl"))
	if len(files) != 1 {
		return ""
	}
	return files[0]
}

// rolloutState は、会話の記録の大きさと、最後に書かれた時点（読めなければゼロ）
type rolloutState struct {
	size int64
	at   time.Time
}

func recordOf(rollout string) rolloutState {
	info, err := os.Stat(rollout)
	if err != nil {
		return rolloutState{}
	}
	return rolloutState{info.Size(), info.ModTime()}
}

// waitTurnEnd は、会話の記録 rollout のターンが終わるのを turnEndWait まで待つ（終わっていれば真）
func waitTurnEnd(ctx context.Context, rollout string) bool {
	by := time.Now().Add(turnEndWait)
	for turnRunning(rollout) {
		if time.Now().After(by) || ctx.Err() != nil {
			return false
		}
		time.Sleep(turnLookEvery)
	}
	return true
}

// turnRunning は、会話の記録 rollout の一番新しいターンが、まだ終わっていないか
func turnRunning(rollout string) bool {
	running := false
	agentio.ScanBackward(rollout, func(line []byte) bool {
		var l struct {
			Type    string `json:"type"`
			Payload struct {
				Type string `json:"type"`
			} `json:"payload"`
		}
		if json.Unmarshal(line, &l) != nil || l.Type != "event_msg" {
			return false
		}
		switch l.Payload.Type {
		case "task_started":
			running = true
			return true
		case "task_complete", "turn_aborted":
			return true
		}
		return false
	})
	return running
}
