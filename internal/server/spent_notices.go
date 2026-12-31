package server

// 役目を終えた知らせを捨てる: 停滞の知らせとマージ催促は、AI の今の様子に向けた文なので、渡せないうちに様子が変わったら渡さずに捨てる。
// 捨てるのは、停滞が解けたときと、渡す直前（通り道に流すとき・呼び出しの結果に載せるとき）。渡せずに戻った物と、起動し直したあとに残っていた物も、渡す直前に見る。
// 渡さずに捨てたら、催促した覚えも消す（AI はまだ聞いていないので、また同じ様子になれば催促する）。
// 後の 1 通が代わった常駐メッセージ（message_host.go の replaceHostHeld）の、渡せずに戻った物もここで捨てる

import (
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
)

// untouched は、知らせ it を、まだ AI に何も渡していないか。通り道に貸している物・「届いた」だけを渡した物・決まり文で会話を起こした物は、
// AI が中身を取りに来るので違う。呼び出しの結果に載せて、渡ったかを確かめている物も違う。
// 起こしたのに取りに来ないままターンが終わった物（unread）は、渡していない物とする
func (it wakeItem) untouched() bool {
	return !it.passing() && (it.unread || (!it.pointed && it.wokenAt.IsZero()))
}

// passing は、知らせ it を渡している途中か（通り道に貸しているか、呼び出しの結果に載せて渡ったかを確かめている）。
// 通り道が、会話が動くまで渡せないと答えた物（heldBy）は、AI に何も渡っていないので違う
func (it wakeItem) passing() bool {
	return it.lentTo != 0 || !it.replied.IsZero()
}

// dropSpentNoticesLocked は、参加者 p のキューから、今の様子に合わない催促と、後の 1 通が代わった常駐メッセージの、渡せずに戻った物を捨てる（h.mu を持って呼ぶ）
func (h *Hub) dropSpentNoticesLocked(p string) {
	h.dropNoticesLocked(p, func(it wakeItem) bool {
		switch it.kind {
		case wakeStall:
			return it.untouched() && !h.stalledLocked(p)
		case wakeMerge:
			return it.untouched() && h.mergeNudgeSpentLocked(it)
		case wakeHost:
			return it.superseded && !it.passing()
		}
		return false
	})
}

// dropMergeNudgeLocked は、参加者 p のキューから、まだ渡していないマージ催促を捨てる（h.mu を持って呼ぶ）
func (h *Hub) dropMergeNudgeLocked(p string) {
	h.dropNoticesLocked(p, func(it wakeItem) bool { return it.kind == wakeMerge && it.untouched() })
}

// dropNoticesLocked は、参加者 p のキューの知らせのうち spent の物を捨て、催促なら、催促した覚えを消す（h.mu を持って呼ぶ）
func (h *Hub) dropNoticesLocked(p string, spent func(wakeItem) bool) {
	var kept []wakeItem
	st, noted := h.stalls[p]
	dropped := false
	for _, it := range h.wakeQueue[p] {
		if !spent(it) {
			kept = append(kept, it)
			continue
		}
		logWake("%d (%s) for participant %s dropped (no longer true)", it.seq, it.kind, p)
		dropped = true
		if it.kind == wakeHost {
			continue
		}
		st.noticed = false
		if it.kind == wakeMerge {
			st.mergeNudged = mergeNudge{}
		}
	}
	if !dropped {
		return
	}
	if noted {
		h.stalls[p] = st
	}
	h.putWakesLocked(p, kept)
}

// mergeNudgeSpentLocked は、マージ催促 it が、もう合わないか: 催促した作業が今の作業でないか、AI が利用者を待っている（決められなければ残す。h.mu を持って呼ぶ）
func (h *Hub) mergeNudgeSpentLocked(it wakeItem) bool {
	room := h.actorOfParticipantHeld(it.participant).Workroom
	if it.mergeOf == nil || room == "" {
		return true
	}
	var nudge bool
	var work *engine.WorkKey
	if h.unlessResting(restWork, func() (err error) {
		nudge, _, _, work, err = h.engine.WorkroomMergeNudge(room, h.stallFactsLocked(it.participant, true), it.mergeOf.Branch, hubSource{h})
		return err
	}) != nil {
		return false
	}
	return !nudge || work == nil || *work != it.mergeOf.Work
}

// replaceNudgeLocked は、催促 it をキューに入れる。同じ種類の古い催促は、渡している途中の物のほかは、中身が渡っていないので代わりに外す（h.mu を持って呼ぶ）
func (h *Hub) replaceNudgeLocked(it wakeItem) {
	older := func(was wakeItem) bool { return was.kind == it.kind && !was.passing() }
	if q := h.wakeQueue[it.participant]; slices.ContainsFunc(q, older) {
		h.putWakesLocked(it.participant, slices.DeleteFunc(slices.Clone(q), older))
	}
	h.enqueueWake(it)
}
