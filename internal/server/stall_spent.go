package server

// 役目を終えた催促を捨てる: 停滞の知らせとマージ催促は、AI の今の様子に向けた文なので、渡せないうちに様子が変わったら渡さずに捨てる。
// 捨てるのは、停滞が解けたときと、渡す直前（通り道に流すとき・呼び出しの返事に載せるとき）。渡せずに戻った物と、起動し直したあとに残っていた物も、渡す直前に見る。
// 渡さずに捨てたら、催促した覚えも消す（AI はまだ聞いていないので、また同じ様子になれば催促する）

import "slices"

// untouched は、知らせ it を、まだ AI に何も渡していないか。通り道に貸している物・「届いた」だけを渡した物・決まり文で会話を起こした物は、
// AI が中身を取りに来るので違う。返事に載せて、渡ったかを確かめている物も違う
func (it wakeItem) untouched() bool {
	return it.lentTo == 0 && it.heldBy == 0 && !it.pointed && it.wokenAt.IsZero() && it.replied.IsZero()
}

// dropSpentNudgesLocked は、参加者 p のキューから、今の様子に合わない催促を捨てる（h.mu を持って呼ぶ）
func (h *Hub) dropSpentNudgesLocked(p string) {
	h.dropNudgesLocked(p, func(it wakeItem) bool {
		switch it.kind {
		case wakeStall:
			return !h.stalledLocked(p)
		case wakeMerge:
			return h.mergeNudgeSpentLocked(it)
		}
		return false
	})
}

// dropMergeNudgeLocked は、参加者 p のキューから、まだ渡していないマージ催促を捨てる（h.mu を持って呼ぶ）
func (h *Hub) dropMergeNudgeLocked(p string) {
	h.dropNudgesLocked(p, func(it wakeItem) bool { return it.kind == wakeMerge })
}

// dropNudgesLocked は、参加者 p のキューの、まだ渡していない知らせのうち spent の催促を捨て、催促した覚えを消す（h.mu を持って呼ぶ）
func (h *Hub) dropNudgesLocked(p string, spent func(wakeItem) bool) {
	var kept []wakeItem
	st, noted := h.stalls[p]
	dropped := false
	for _, it := range h.wakeQueue[p] {
		if !it.untouched() || !spent(it) {
			kept = append(kept, it)
			continue
		}
		logWake("%d (%s) for participant %s dropped (no longer true)", it.seq, it.kind, p)
		dropped = true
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
	nudge, _, _, work, err := h.engine.WorkroomMergeNudge(room, h.stallFactsLocked(it.participant, true), it.mergeOf.branch, hubSource{h})
	if err != nil {
		return false
	}
	return !nudge || work == nil || *work != it.mergeOf.work
}

// replaceNudgeLocked は、催促 it をキューに入れる。同じ種類の、まだ渡していない古い催促は、代わりに外す（h.mu を持って呼ぶ）
func (h *Hub) replaceNudgeLocked(it wakeItem) {
	older := func(was wakeItem) bool { return was.kind == it.kind && was.untouched() }
	if q := h.wakeQueue[it.participant]; slices.ContainsFunc(q, older) {
		h.putWakesLocked(it.participant, slices.DeleteFunc(slices.Clone(q), older))
	}
	h.enqueueWake(it)
}
