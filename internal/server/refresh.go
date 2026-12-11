package server

import (
	"fmt"
	"net/http"
	"os"
	"strings"

	"github.com/umaxyon/matomezu/internal/engine"
)

// refreshRefused は、リフレッシュリクエスト req を、参加者 participant の頼みとして受けられないときの断り（受けられる・頼みが無いなら nil）。
// 受けるのは、結んだ会話の AI のプログラムが、会話を空にできると名乗った参加者だけ（h.mu を持って呼ぶ）
func (h *Hub) refreshRefused(req *engine.RefreshRequest, participant string) *Performed {
	if req == nil || h.participantNotes[participant].Refreshable {
		return nil
	}
	return &Performed{OK: false, Reason: reasonRefused, Detail: "your AI program has not told matomezu that it can have its conversation cleared, so nothing was written. Your conversation is not cleared: tell the user, and go on with the rest of what you were asked without waiting for it to be cleared."}
}

// keepRefresh は、受けたリフレッシュリクエスト req を参加者 participant に覚える（前の頼みは置き換える。h.mu を持って呼ぶ）。
// バルクはもう書いたので、覚えを置き場所に書けなくても断らず、覚えを前に戻して stderr に出す（書き込みは済んでいる。会話は空にならない）
func (h *Hub) keepRefresh(req *engine.RefreshRequest, participant string) {
	if req == nil || participant == "" {
		return
	}
	was := h.participantNotes[participant]
	n := was
	n.RefreshDue = noticeHead + req.Text // AI のプログラムが空にしたあとの新しい会話に打つ（利用者の話には数えない）
	n.RefreshLent = refreshLent{}
	n.HandoffAsked = nil
	h.participantNotes[participant] = n
	if err := h.putParticipantNotes(); err != nil {
		h.participantNotes[participant] = was
		fmt.Fprintf(os.Stderr, "%s the refresh request of %s is not kept: %v\n", stamp(), participant, err)
	}
}

// NoteRefreshable は、会話のセッション session に結んだ参加者に、その AI のプログラムが会話を空にできると名乗ったことを覚える
func (h *Hub) NoteRefreshable(session string) error {
	id := h.joinedOfSession(session)
	if id == "" {
		return nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	n, ok := h.participantNotes[id]
	if !ok || n.Refreshable {
		return nil
	}
	n.Refreshable = true
	h.participantNotes[id] = n
	if err := h.putParticipantNotes(); err != nil {
		return err
	}
	h.announceLive(id)
	return nil
}

// TakeRefresh は、会話のセッション session に結んだ参加者が受けたリフレッシュリクエストの文（無ければ空）。渡したら RefreshLent へ移し
// （空にしたあとの会話が始まるまで残す。RefreshStarted）、空にしたあとの新しい会話がその文で始まるターンを、知らせで始まったと見る（rememberLent）
func (h *Hub) TakeRefresh(session string) (string, error) {
	id := h.joinedOfSession(session)
	if id == "" {
		return "", nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	n := h.participantNotes[id]
	if n.RefreshDue == "" {
		return "", nil
	}
	text := h.shortMarkedHeld(n.RefreshDue) // 貸した文と新しい会話の最初の話を突き合わせるので、縮めてから覚える
	n.RefreshDue = ""
	n.RefreshLent = refreshLent{Text: text, Session: session}
	h.participantNotes[id] = n
	if err := h.putParticipantNotes(); err != nil {
		return "", err
	}
	h.rememberLent(text)
	return text, nil
}

// aiRefreshDue は、AI のプログラムの部品がターンの終わりに訊く、そのセッションが受けたリフレッシュリクエストの文（{"text"}。無ければ空）
func (o Options) aiRefreshDue(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SessionID string `json:"sessionId"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	text, err := o.Hub.TakeRefresh(req.SessionID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, struct {
		Text string `json:"text"`
	}{text})
}

// refreshLent は、部品に渡したリフレッシュリクエストの文 Text と、渡したときの会話のセッション id Session
type refreshLent struct {
	Text    string `json:"text"`
	Session string `json:"session"`
}

// RefreshStarted は、セッション session のターンの入力 prompt が、部品に渡したリフレッシュリクエストの文（RefreshLent）で、会話が渡したときと別なら、
// その参加者の会話は空になったと見て消す（空にしたあとの会話は新しいセッションなので、文で参加者を引く。文はワークルームの名前を持つので、
// ほかの参加者の物と重ならない（1 つのワークルームに参加者は 1 人））。同じ会話にその文が打たれたら空にならなかったので、残して、そのターンの終わりに TurnEndDue が伝える
func (h *Hub) RefreshStarted(session, prompt string) error {
	prompt = strings.TrimSpace(prompt)
	if prompt == "" {
		return nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for id, n := range h.participantNotes {
		if n.RefreshLent.Text == "" || n.RefreshLent.Text != prompt {
			continue
		}
		if n.RefreshLent.Session == session {
			return nil
		}
		n.RefreshLent = refreshLent{}
		h.participantNotes[id] = n
		return h.putParticipantNotes()
	}
	return nil
}

// refreshFailedText は、部品に渡したのに空にしたあとの会話が始まらなかったとき、ターンの終わりに AI に 1 度だけ渡す文
const refreshFailedText = "Your conversation could not be cleared after you asked for it. Tell the user, in the user's language: the conversation could not be cleared; if the amount of context matters, run /clear."

// TurnEndDue は、会話のセッション session に結んだ参加者が、ターンを終える前にする事（AI に渡す英語の文。無ければ空）。
// 会話を空にできると名乗った参加者には: 部品に渡したのに空にならなかった頼みがあれば、それを伝える文（1 度だけ。渡したら消す）。
// 空にする頼みをまだ部品が受け取っていなければ空（このターンの終わりに空になる）。ワークルームの引継ぎ対象チケットの事とノートを書いて会話を空にする頼み
// （エンジンの HandoffDue。作業が替わった常駐メッセージのあとに先に渡していても、AI が頼みを出すまで毎ターン）があれば、それ。
// どの参加者にも、ほかにする事が無ければ、作業中で利用者を待っていないときに作業ごとに 1 度、今の作業を続けるよう促す文（goOnNudgeLocked。空にならなかった知らせにも、改行して続ける）
func (h *Hub) TurnEndDue(session string) (string, error) {
	id := h.joinedOfSession(session)
	if id == "" {
		return "", nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	n := h.participantNotes[id]
	failed := ""
	if n.Refreshable {
		if n.RefreshDue != "" {
			return "", nil
		}
		if n.RefreshLent.Text != "" {
			n.RefreshLent = refreshLent{}
			h.participantNotes[id] = n
			if err := h.putParticipantNotes(); err != nil {
				return "", err
			}
			failed = refreshFailedText
		} else if room := h.actorOfParticipantHeld(id).Workroom; room != "" {
			due, _, err := h.engine.HandoffDue(room, hubSource{h})
			if err != nil || due.Text != "" {
				return due.Text, err
			}
		}
	}
	start, err := h.goOnNudgeLocked(id)
	if err != nil {
		return failed, err
	}
	return strings.TrimSpace(failed + "\n" + start), nil
}

// handoffAheadHeld は、参加者 id に、前の作業の事とノートを書いて会話を空にする頼みを今渡すなら、その頼み（h.mu を持って呼ぶ）。
// 会話を空にできると名乗った参加者で、リフレッシュリクエストを受けていない（部品に渡していない）間の、ワークルームの引継ぎ対象チケットへの頼み
func (h *Hub) handoffAheadHeld(id string) (engine.Handoff, bool) {
	n := h.participantNotes[id]
	if !n.Refreshable || n.RefreshDue != "" || n.RefreshLent.Text != "" {
		return engine.Handoff{}, false
	}
	room := h.actorOfParticipantHeld(id).Workroom
	if room == "" {
		return engine.Handoff{}, false
	}
	due, ok, err := h.engine.HandoffDue(room, hubSource{h})
	if err != nil {
		fmt.Fprintf(os.Stderr, "%s could not read the handoff of %s: %v\n", stamp(), id, err)
		return engine.Handoff{}, false
	}
	return due, ok
}

// handoffGone は、キューの会話を空にする頼み it が、もう要らないか（空にする頼みを受けた・前の作業が替わった・無くなった。h.mu を持って呼ぶ）。
// 要らない頼みを渡すと、空にしたあとの会話がもう一度空にしてしまう
func (h *Hub) handoffGone(it wakeItem) bool {
	due, ok := h.handoffAheadHeld(it.participant)
	return !ok || due.Target != it.handoff
}

// askHandoffAheadHeld は、このバルクで常駐メッセージを受けた参加者に、前の作業の事とノートを書いて会話を空にする頼みを先に渡す（同じ前の作業には 1 度。h.mu を持って呼ぶ）。
// ターンの終わりのフックが止めて頼む（AI のプログラムが黄色の差し止めを出す）前に、作業が替わった常駐メッセージのすぐ後ろで頼む。
// 行った参加者 self（常駐メッセージは結果の notice で受ける）には notice に足して返し、ほかの参加者にはキューに積む
func (h *Hub) askHandoffAheadHeld(envelopes []hostEnvelope, messages []engine.HostMessage, actor *engine.Actor, self, notice string) string {
	ask := func(id string) (string, bool) {
		due, ok := h.handoffAheadHeld(id)
		n := h.participantNotes[id]
		if !ok || (n.HandoffAsked != nil && *n.HandoffAsked == due.Target) {
			return "", false
		}
		was := n
		n.HandoffAsked = &due.Target
		h.participantNotes[id] = n
		if err := h.putParticipantNotes(); err != nil {
			h.participantNotes[id] = was
			fmt.Fprintf(os.Stderr, "%s the handoff asked of %s is not kept: %v\n", stamp(), id, err)
			return "", false
		}
		return pluginHostLine(due.Plugin, due.Text), true
	}
	asked := map[string]bool{}
	for _, e := range envelopes {
		if asked[e.participant] {
			continue
		}
		asked[e.participant] = true
		if line, ok := ask(e.participant); ok {
			h.enqueueWake(wakeItem{participant: e.participant, kind: wakeHandoff, line: line, handoff: *h.participantNotes[e.participant].HandoffAsked})
		}
	}
	if self == "" || actor == nil || actor.Kind != "ai" {
		return notice
	}
	for _, m := range messages {
		if m.Workroom != actor.Workroom {
			continue
		}
		if line, ok := ask(self); ok {
			if notice == "" {
				return line
			}
			return notice + " " + line
		}
		break
	}
	return notice
}

// aiHandoffDue は、ターンの終わりのフックが訊く、そのセッションの AI がターンを終える前にする事（{"text"}。無ければ空。TurnEndDue）
func (o Options) aiHandoffDue(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SessionID string `json:"sessionId"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	text, err := o.Hub.TurnEndDue(req.SessionID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, struct {
		Text string `json:"text"`
	}{text})
}
