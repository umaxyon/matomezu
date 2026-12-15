package server

// 呼び出しの返事に載せた知らせが、AI に渡ったかを確かめる: AI のプログラムには、ツールの返事を自分のスクリプトで受け、その一部だけを AI に渡す物がある。
// 返事に載せただけでは渡せたと言えないので、渡ったかをフックが確かめると名乗った（checksReplies）セッションの参加者には、返事に載せた知らせを、確かめた答えが来るまでキューに残す（wakeItem の replied）。
// ターンの終わりのフックが、確かめていない知らせを訊き（RepliedNotices）、会話の記録と照らして答える（HeardReplies）。渡っていた物はキューから外し、渡っていない物は起こす知らせとして流し直す。
// 名乗らないセッションの参加者には、返事に載せたら渡せたとする。会話を空にする頼みは、ターンの終わりの問いへの答えでも渡すので、残さない（refresh.go）。
//
//	POST /api/ai/replied-notices        {"sessionId"} そのセッションの参加者の、返事に載せてまだ確かめていない知らせ {"since", "notices": [{"id", "text"}]}（since は一番古い物を載せた時点。無ければ notices は空）
//	POST /api/ai/replied-notices/heard  {"sessionId", "heard": [id], "unheard": [id]} 確かめた答え。{} を返す

import (
	"net/http"
	"slices"
	"strconv"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// unheardMax は、返事に載せた知らせが AI に渡っていないと答えられる回数の上限（渡る道がその返事しか無く、毎回捨てられるとき、AI を起こし続けないように、渡せたとする）
const unheardMax = 3

// joinedReply は、呼び出しの返事に載せて、まだ確かめていない「参加しました」の文
type joinedReply struct {
	id      int64 // 知らせの番号（キューの知らせと同じ並びから振る）
	text    string
	at      time.Time // 返事に載せた時点（確かめた答えが来た物は 0）
	unheard int       // 渡っていないと答えられた回数
}

// holdRepliedHeld は、参加者 id のキューの知らせ it を、呼び出しの返事に載せたあとも、渡ったと確かめるまでキューに残すか（残すなら、載せた印を付ける。h.mu を持って呼ぶ）
func (h *Hub) holdRepliedHeld(id string, it *wakeItem, now time.Time) bool {
	if !h.checksReplies[id] || it.kind == wakeHandoff {
		return false
	}
	it.replied, it.heldBy, it.lentWith = now, 0, 0
	return true
}

// passesReplyHeld は、呼び出しの返事に載せたのに AI に渡らなかった知らせ it を、次の返事には載せずに通り道に任せるか（同じ返事の受け方で、また捨てられる。
// 届く通り道が無い物と、返事でしか渡せない物は、返事に載せる。h.mu を持って呼ぶ）
func (h *Hub) passesReplyHeld(id string, it wakeItem) bool {
	if it.unheard == 0 || it.replyOnly || it.pointed {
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

// RepliedNotices は、セッション sessionID の参加者の、呼び出しの返事に載せて、AI に渡ったかをまだ確かめていない知らせ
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
		if j, ok := h.joinedReplies[id]; ok && !j.at.IsZero() {
			add(j.id, j.text, j.at)
		}
		for _, it := range h.wakeQueue[id] {
			if !it.replied.IsZero() {
				add(it.seq, it.line, it.replied)
			}
		}
	}
	return out
}

// HeardReplies は、セッション sessionID の参加者の、呼び出しの返事に載せた知らせのうち、AI に渡っていた物 heard と渡っていなかった物 unheard を受ける。
// 渡っていなかった「参加しました」は、伝えていないことに戻して、参加の知らせで起こす
func (h *Hub) HeardReplies(sessionID string, heard, unheard []string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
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
			it.unheard++
			logWake("%d (%s) on a reply did not enter the conversation of participant %s (%d)", it.seq, it.kind, id, it.unheard)
			if it.unheard < unheardMax {
				it.replied, it.pointed, it.notBefore = time.Time{}, false, time.Time{}
				kept = append(kept, it)
			}
		}
		if changed {
			h.putWakesLocked(id, kept)
			h.signalWakes(id)
		}
	}
	return nil
}

// heardJoinedHeld は、参加者 id の返事に載せた「参加しました」について、HeardReplies の答えを当てる（h.mu を持って呼ぶ）
func (h *Hub) heardJoinedHeld(id string, heard, unheard []string) error {
	j, ok := h.joinedReplies[id]
	if !ok || j.at.IsZero() {
		return nil
	}
	seq := strconv.FormatInt(j.id, 10)
	lost := slices.Contains(unheard, seq)
	if !lost && !slices.Contains(heard, seq) {
		return nil
	}
	j.at = time.Time{}
	j.unheard++
	if !lost || j.unheard >= unheardMax {
		delete(h.joinedReplies, id)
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
	if at < 0 {
		delete(h.joinedReplies, id)
		return nil
	}
	room := ""
	for _, r := range rooms {
		if r.ID == records[at].Workroom {
			room = r.Name
		}
	}
	n := h.participantNotes[id]
	n.Told = false
	h.participantNotes[id] = n
	if err := h.putParticipantNotes(); err != nil {
		n.Told = true
		h.participantNotes[id] = n
		return err
	}
	h.joinedReplies[id] = j
	h.enqueueWake(joinedWake(id, room))
	return nil
}

// keepJoinedReplyHeld は、参加者 id への呼び出しの返事に載せた「参加しました」の文 text を、渡ったと確かめるまで覚える（確かめると名乗っていなければ覚えない。h.mu を持って呼ぶ）
func (h *Hub) keepJoinedReplyHeld(id, text string, now time.Time) {
	if !h.checksReplies[id] {
		return
	}
	if h.joinedReplies == nil {
		h.joinedReplies = map[string]joinedReply{}
	}
	h.wakeSeq++
	h.joinedReplies[id] = joinedReply{id: h.wakeSeq, text: text, at: now, unheard: h.joinedReplies[id].unheard}
}

// HeardChecksReplies は、セッション sessionID のフックが、呼び出しの返事に載せた知らせが AI に渡ったかを確かめると名乗ったことを受ける
func (h *Hub) HeardChecksReplies(sessionID string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, id := range h.repliedSessionHeld(sessionID) {
		if h.checksReplies == nil {
			h.checksReplies = map[string]bool{}
		}
		h.checksReplies[id] = true
	}
}

func (o Options) aiRepliedNotices(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SessionID string `json:"sessionId"`
	}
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
