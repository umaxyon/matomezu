package server

// 呼び出しの結果に載せた知らせが、AI に渡ったかを確かめる: AI のプログラムには、ツールの呼び出しの結果を自分のスクリプトで受け、その一部だけを AI に渡す物がある。
// 呼び出しの結果に載せただけでは渡せたと言えないので、渡ったかをフックが確かめると名乗った（checksReplies）セッションの参加者には、呼び出しの結果に載せた知らせを、確かめた答えが来るまでキューに残す（wakeItem の replied）。
// ターンの終わりのフックが、確かめていない知らせを訊き（RepliedNotices）、会話の記録と照らして答える（HeardReplies）。渡っていた物はキューから外し、渡っていない物は起こす知らせとして流し直す。
// 外れた参加者の会話に結果で伝えた、外れた事の知らせも同じに確かめる（departure.go の Reply。キューでなく、外れた参加者の記録が持つ）。
// 名乗らないセッションの参加者には、呼び出しの結果に載せたら渡せたとする。会話を空にする頼みは、ターンの終わりの問いへの答えでも渡すので、残さない（refresh.go）。
//
//	POST /api/ai/replied-notices        {"sessionId"} そのセッションの参加者の、呼び出しの結果に載せてまだ確かめていない知らせ {"since", "notices": [{"id", "text"}]}（since は一番古い物を載せた時点。無ければ notices は空）
//	POST /api/ai/replied-notices/heard  {"sessionId", "heard": [id], "unheard": [id]} 確かめた答え。{} を返す

import (
	"cmp"
	"net/http"
	"slices"
	"strconv"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// heldReply は、呼び出しの結果に載せて、まだ確かめていない「参加しました」か、外れた事の知らせの文
type heldReply struct {
	ID   int64     `json:"id"` // 知らせの番号（キューの知らせと同じ並びから振る）
	Text string    `json:"text"`
	At   time.Time `json:"at"` // 呼び出しの結果に載せた時点
}

// holdRepliedHeld は、参加者 id のキューの知らせ it を、文 text で呼び出しの結果に載せたあとも、渡ったと確かめるまでキューに残すか（残すなら、載せた印と載せた文を付ける。h.mu を持って呼ぶ）
func (h *Hub) holdRepliedHeld(id string, it *wakeItem, text string, now time.Time) bool {
	if !h.checksReplies[id] || it.kind == wakeHandoff {
		return false
	}
	it.replied, it.repliedText, it.heldBy, it.lentWith = now, text, 0, 0
	return true
}

// passesReplyHeld は、呼び出しの結果に載せたのに AI に渡らなかった知らせ it を、次の呼び出しの結果には載せずに通り道に任せるか（同じ結果の受け方で、また捨てられる。
// 届く通り道が無い物と、呼び出しの結果でしか渡せない物は、呼び出しの結果に載せる。h.mu を持って呼ぶ）
func (h *Hub) passesReplyHeld(id string, it wakeItem) bool {
	if !it.unheard || it.replyOnly || it.pointed {
		return false
	}
	n := h.participantNotes[id]
	for l := range h.wakeLines {
		if h.lendsTo(l, n) {
			return true
		}
	}
	return false
}

// repliedSessionHeld は、セッション sessionID に結ばれた参加者（h.mu を持って呼ぶ）
func (h *Hub) repliedSessionHeld(sessionID string) []string {
	var ids []string
	if sessionID == "" {
		return nil
	}
	for id, n := range h.participantNotes {
		if n.SessionID == sessionID {
			ids = append(ids, id)
		}
	}
	slices.Sort(ids)
	return ids
}

// RepliedNotices は、セッション sessionID の参加者の、呼び出しの結果に載せて、AI に渡ったかをまだ確かめていない知らせ
func (h *Hub) RepliedNotices(sessionID string) aiwire.RepliedNotices {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := aiwire.RepliedNotices{Notices: []aiwire.RepliedNotice{}}
	add := func(seq int64, text string, at time.Time) {
		if out.Since.IsZero() || at.Before(out.Since) {
			out.Since = at
		}
		out.Notices = append(out.Notices, aiwire.RepliedNotice{ID: strconv.FormatInt(seq, 10), Text: text})
	}
	for _, id := range h.repliedSessionHeld(sessionID) {
		if j := h.participantNotes[id].JoinedReply; j != nil {
			add(j.ID, j.Text, j.At)
		}
		for _, it := range h.wakeQueue[id] {
			if !it.replied.IsZero() {
				add(it.seq, cmp.Or(it.repliedText, it.line), it.replied) // 載せた文を持たずに残した物は、行に指示も入っている
			}
		}
	}
	if i := h.departureOfSessionHeld(sessionID); i >= 0 {
		if r := h.departures[i].Reply; r != nil {
			add(r.ID, r.Text, r.At)
		}
	}
	return out
}

// HeardReplies は、セッション sessionID の参加者の、呼び出しの結果に載せた知らせのうち、AI に渡っていた物 heard と渡っていなかった物 unheard を受ける。
// 渡っていなかった「参加しました」は、伝えていないことに戻して、参加の知らせで起こす。
// 渡っていなかった、外れた事の知らせも、伝えていないことに戻す（heardDepartureHeld）
func (h *Hub) HeardReplies(sessionID string, heard, unheard []string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.heardDepartureHeld(h.departureOfSessionHeld(sessionID), heard, unheard)
	for _, id := range h.repliedSessionHeld(sessionID) {
		if err := h.heardJoinedHeld(id, heard, unheard); err != nil {
			return err
		}
		var kept []wakeItem
		changed := false
		for _, it := range h.wakeQueue[id] {
			seq := strconv.FormatInt(it.seq, 10)
			lost := slices.Contains(unheard, seq)
			if it.replied.IsZero() || (!lost && !slices.Contains(heard, seq)) {
				kept = append(kept, it)
				continue
			}
			changed = true
			if !lost {
				continue
			}
			logWake("%d (%s) on a reply did not enter the conversation of participant %s", it.seq, it.kind, id)
			// 「届いた」だけを渡し済みの物（pointed）は、そのままにして次の呼び出しの結果に載せる（「届いた」で何度も起こさない）
			it.replied, it.repliedText, it.unheard = time.Time{}, "", true
			kept = append(kept, it)
		}
		if changed {
			h.putWakesLocked(id, kept)
			h.signalWakes(id)
		}
	}
	return nil
}

// heardJoinedHeld は、参加者 id の呼び出しの結果に載せた「参加しました」について、HeardReplies の答えを当てる（h.mu を持って呼ぶ）
func (h *Hub) heardJoinedHeld(id string, heard, unheard []string) error {
	n := h.participantNotes[id]
	if n.JoinedReply == nil {
		return nil
	}
	seq := strconv.FormatInt(n.JoinedReply.ID, 10)
	lost := slices.Contains(unheard, seq)
	if !lost && !slices.Contains(heard, seq) {
		return nil
	}
	records, err := h.participantsHeld()
	if err != nil {
		return err
	}
	rooms, err := h.workroomsHeld()
	if err != nil {
		return err
	}
	at := slices.IndexFunc(records, func(r participantRecord) bool { return r.ID == id && r.accepted() })
	lost = lost && at >= 0
	was := n
	n.JoinedReply = nil
	n.Told = !lost
	h.participantNotes[id] = n
	if err := h.putParticipantNotes(); err != nil {
		h.participantNotes[id] = was
		return err
	}
	h.signalWatchSessionsLocked()
	if !lost {
		return nil
	}
	room := ""
	for _, r := range rooms {
		if r.ID == records[at].Workroom {
			room = r.Name
		}
	}
	h.enqueueWake(joinedWake(id, room))
	return nil
}

// heldReplyHeld は、呼び出しの結果に載せる文 text の、渡ったと確かめるまでの控え（その会話のフックが確かめると名乗っていなければ（checks）nil。h.mu を持って呼ぶ）
func (h *Hub) heldReplyHeld(checks bool, text string, now time.Time) *heldReply {
	if !checks {
		return nil
	}
	h.wakeSeq++
	return &heldReply{ID: h.wakeSeq, Text: text, At: now}
}

// HeardChecksReplies は、セッション sessionID のフックが、呼び出しの結果に載せた知らせが AI に渡ったかを確かめると名乗ったことを受ける
func (h *Hub) HeardChecksReplies(sessionID string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, id := range h.repliedSessionHeld(sessionID) {
		if h.checksReplies == nil {
			h.checksReplies = map[string]bool{}
		}
		h.checksReplies[id] = true
	}
	if i := h.departureOfSessionHeld(sessionID); i >= 0 && !h.departures[i].ChecksReplies {
		h.departures[i].ChecksReplies = true
		h.saveDeparturesHeld()
	}
}

func (o Options) aiRepliedNotices(w http.ResponseWriter, r *http.Request) {
	var req aiwire.SessionRequest
	if !readJSON(w, r, &req) {
		return
	}
	writeJSON(w, o.Hub.RepliedNotices(req.SessionID))
}

func (o Options) aiHeardReplies(w http.ResponseWriter, r *http.Request) {
	var req aiwire.HeardReplies
	if !readJSON(w, r, &req) {
		return
	}
	if err := o.Hub.HeardReplies(req.SessionID, req.Heard, req.Unheard); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, struct{}{})
}
