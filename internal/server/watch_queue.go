package server

// 起こす知らせのキュー: 参加者ごとに知らせを入れ、役目の終わった物を捨て、通り道に 1 つずつ貸して結果（ack）を受ける。通り道に流さない物は、呼び出しの結果で渡す。知らせの決まりは watch.go

import (
	"slices"
	"strconv"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// signalWakes は、参加者 participant に届く通り道に、流せる知らせがあるかもしれないと合図する（h.mu を持って呼ぶ）
func (h *Hub) signalWakes(participant string) {
	n := h.participantNotes[participant]
	for l := range h.wakeLines {
		if h.lendsTo(l, n) {
			select {
			case l.ready <- struct{}{}:
			default:
			}
		}
	}
}

// enqueueWake は、参加者 it.participant のキューに知らせ it を入れ、届く通り道に合図する（h.mu を持って呼ぶ）
func (h *Hub) enqueueWake(it wakeItem) {
	h.wakeSeq++
	it.seq = h.wakeSeq
	it.act = h.wakeAct
	// 文に埋めた印の id は入れるときに AI に見せる形にする（1 回の知らせに入るかと、貸した文との突き合わせは、縮めたあとの文で決まる）
	it.line, it.head, it.body = h.shortMarkedHeld(it.line), h.shortMarkedHeld(it.head), h.shortMarkedHeld(it.body)
	q := append(h.wakeQueue[it.participant], it)
	if over := len(q) - wakeQueueMax; over > 0 {
		for _, gone := range q[:over] {
			if gone.lentTo == 0 && gone.replied.IsZero() { // 通り道に貸している物と、呼び出しの結果に載せた物は、渡せたかもしれないので知らせない
				h.tellDroppedHeld(gone, dropOverflow)
			}
		}
		q = q[over:]
	}
	h.putWakesLocked(it.participant, q)
	n := h.participantNotes[it.participant]
	var lines []int64
	for l := range h.wakeLines {
		if h.lendsTo(l, n) {
			lines = append(lines, l.id)
		}
	}
	logWake("%d (%s) queued for participant %s (host %q, session %q): lines that reach it %v", it.seq, it.kind, it.participant, n.WakeHost, n.WakeSession, lines)
	h.signalWakes(it.participant)
}

// stale は、知らせ it が、もう役目を終えているか（joined は受け入れ済みの参加者の id。h.mu を持って呼ぶ）
func (h *Hub) stale(it wakeItem, joined map[string]bool) bool {
	switch it.kind {
	case wakeAccepted:
		return h.participantNotes[it.participant].Told
	case wakeDeclined, wakeCancelled:
		i := h.departureOfParticipantHeld(it.participant)
		return i < 0 || h.departures[i].Told
	case wakeAwaiting:
		return !joined[it.participant] || h.awaitedGone(it.awaited)
	case wakeHandoff:
		return !joined[it.participant] || h.handoffGone(it)
	default:
		return !joined[it.participant]
	}
}

// nextWake は、通り道 l に流す知らせを 1 つ選んで l に貸し、流す形にして返す（無ければ false）。役目を終えた知らせは捨てる。
// 参加者ごとにキューの先頭から見て、呼び出しの結果だけで渡す物と、呼び出しの結果に載せて渡ったかを確かめている物と、1 回の知らせに入りきらず「届いた」を渡し済みの物は飛ばす。
// 貸している物か、流し直しか会話が動くのを待っている物に当たったら、その参加者の後ろの物も流さない（順を守る）。結果を待たない通り道（Ahead）は、自分が借りている物を飛ばして続きを流す。
// 1 回の知らせに入りきらない AI 間メッセージは、「届いた」だけの知らせにして貸す
func (h *Hub) nextWake(l *wakeLine, now time.Time) (aiwire.WakeOut, bool) {
	joined := h.joinedParticipants()
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, ok := h.wakeLines[l]; !ok {
		return aiwire.WakeOut{}, false
	}
	var pick *wakeItem
	for id := range h.wakeQueue {
		if !h.lendsTo(l, h.participantNotes[id]) {
			continue
		}
		h.dropSpentNoticesLocked(id)
		q := h.wakeQueue[id]
		kept := q[:0]
		for _, it := range q {
			if !h.stale(it, joined) {
				kept = append(kept, it)
			}
		}
		if len(kept) != len(q) {
			h.putWakesLocked(id, kept)
		}
		if len(kept) == 0 {
			continue
		}
		for i := range kept {
			it := &kept[i]
			if it.replyOnly || !it.replied.IsZero() || (it.pointed && (!l.limits.fits(it.line) || !l.limits.fits(h.instructedHeld(*it).line))) {
				continue
			}
			// watch 側のリフレッシュの準備中・新会話立ち上げ待ち・会話のコンパクトの間は、通常 wake を抑止する（失敗通知 wakeRefreshFailed は除く）
			if it.kind != wakeRefreshFailed && h.refreshingOnWatchLocked(id) {
				break
			}
			if l.limits.Ahead && it.lentTo == l.id || h.handoffWaits(*it) {
				continue
			}
			if it.lentTo == 0 && it.heldBy == 0 && !now.Before(it.notBefore) && (pick == nil || it.seq < pick.seq) {
				pick = it
			}
			break
		}
	}
	if pick == nil {
		return aiwire.WakeOut{}, false
	}
	pick.lentTo = l.id
	given := h.instructedHeld(*pick)
	pick.lentPointer = !l.limits.fits(given.line)
	text := wakeText(given, l.limits)
	var with []string
	if !pick.lentPointer && pick.act != "" && l.limits.Breaks {
		// 同じアクションバルクから出た続きの知らせを、1 回の知らせに入るだけ一緒に貸す
		q := h.wakeQueue[pick.participant]
		at := slices.IndexFunc(q, func(it wakeItem) bool { return it.seq == pick.seq })
		for i := at + 1; i < len(q); i++ {
			it := &q[i]
			if it.act != pick.act || h.handoffWaits(*it) || it.lentTo != 0 || it.heldBy != 0 || it.replyOnly || !it.replied.IsZero() || it.pointed || now.Before(it.notBefore) {
				break
			}
			joined := text + "\n" + wakeText(h.instructedHeld(*it), l.limits)
			if !l.limits.fits(joined) {
				break
			}
			text = joined
			it.lentTo, it.lentWith = l.id, pick.seq
			with = append(with, strconv.FormatInt(it.seq, 10))
		}
	}
	if pick.lentPointer {
		head := noticeHead
		if pick.kind == wakeMessage {
			head = pick.head + " "
		}
		text = head + "too long, call any matomezu tool"
	}
	text = l.limits.shape(text)
	h.rememberLent(text)
	logWake("%d (%s) lent to line %d (with %d more)", pick.seq, pick.kind, l.id, len(with))
	return aiwire.WakeOut{Line: l.id, ID: strconv.FormatInt(pick.seq, 10), Session: h.participantNotes[pick.participant].SessionID, Text: text, With: with}, true
}

// AckWake は、通り道 line に貸した知らせ id の結果 result を受ける（一緒に貸した知らせにも同じに当てる。頭が役目を終えてキューから外れていても当てる）。
// 貸した通り道からの結果だけを受け、ほかは何もしない。会話が動くのを待つ知らせ（heldBy）には、待つと答えた通り道の failed だけを受ける
func (h *Hub) AckWake(line int64, id, result string, now time.Time) {
	seq, err := strconv.ParseInt(id, 10, 64)
	if err != nil {
		return
	}
	logWake("%d on line %d: %s", seq, line, result)
	h.mu.Lock()
	defer h.mu.Unlock()
	for participant, q := range h.wakeQueue {
		kept, matched := applyWakeResult(q, line, seq, result, now)
		if !matched {
			continue
		}
		if result == aiwire.WakeWoken {
			time.AfterFunc(wakeUnreadAfter, h.recheckWakes)
		}
		switch result {
		case aiwire.WakeDelivered, aiwire.WakeWoken:
			if h.wakeAbsent[participant][line] {
				delete(h.wakeAbsent[participant], line)
				defer h.noteWakesLocked()
			}
		case aiwire.WakeAbsent:
			if h.wakeAbsent == nil {
				h.wakeAbsent = map[string]map[int64]bool{}
			}
			if h.wakeAbsent[participant] == nil {
				h.wakeAbsent[participant] = map[int64]bool{}
			}
			h.wakeAbsent[participant][line] = true
			defer h.noteWakesLocked()
		case aiwire.WakeHeld:
		default:
			time.AfterFunc(wakeRetry, func() {
				h.mu.Lock()
				defer h.mu.Unlock()
				h.signalWakes(participant)
			})
		}
		h.putWakesLocked(participant, kept)
		h.dropReturnedHeld(participant)
		h.signalWakes(participant)
		return
	}
}

// applyWakeResult は、参加者 1 人分のキューに配達結果を当てる。元のキューは変えず、結果を受ける知らせがなければ false を返す
func applyWakeResult(q []wakeItem, line, seq int64, result string, now time.Time) ([]wakeItem, bool) {
	answered := func(it wakeItem) bool {
		return (it.seq == seq || it.lentWith == seq) && (it.lentTo == line || (it.heldBy == line && result == aiwire.WakeFailed))
	}
	if !slices.ContainsFunc(q, answered) {
		return q, false
	}
	kept := q[:0:0]
	for _, it := range q {
		if !answered(it) {
			kept = append(kept, it)
			continue
		}
		if result == aiwire.WakeHeld {
			it.lentTo, it.heldBy = 0, line
			kept = append(kept, it)
			continue
		}
		it.lentTo, it.lentWith, it.heldBy = 0, 0, 0
		switch result {
		case aiwire.WakeDelivered:
			if !it.lentPointer {
				continue // 渡せたのでキューから外す
			}
			it.pointed = true
		case aiwire.WakeAbsent:
			it.replyOnly = true
		case aiwire.WakeWoken: // 溜まっているほかの知らせと一緒に、下で印を付ける
		default:
			it.notBefore = now.Add(wakeRetry)
		}
		kept = append(kept, it)
	}
	if result == aiwire.WakeWoken {
		// 起きた AI の次の呼び出しの結果で全部渡るので、溜まっているほかの知らせでは起こさない
		for i := range kept {
			if it := &kept[i]; it.lentTo == 0 && it.replied.IsZero() {
				it.replyOnly, it.wokenAt, it.unread = true, now, false
			}
		}
	}
	return kept, true
}

// noteUnreadWakesHeld は、参加者 id のターンが終わったとき、会話を起こしたのに残っている知らせに、AI が MCP 公開ツールを呼ばなかった印を付ける（未配達のメッセージと数える。h.mu を持って呼ぶ）
func (h *Hub) noteUnreadWakesHeld(id string) {
	q := slices.Clone(h.wakeQueue[id])
	changed := false
	for i := range q {
		if !q[i].wokenAt.IsZero() && !q[i].unread && q[i].replied.IsZero() {
			q[i].unread, changed = true, true
		}
	}
	if changed {
		h.putWakesLocked(id, q)
	}
}

// retryWakesHeld は、参加者 id の、失敗して間を置いている知らせを、すぐ流せるようにする（ターンが終わり、会話が入力を待つので。h.mu を持って呼ぶ）。
// 通り道が、会話が動くまで渡せないと答えた物（heldBy）は、その通り道の答えを待つので変えない
func (h *Hub) retryWakesHeld(id string) {
	waited := false
	for i := range h.wakeQueue[id] {
		it := &h.wakeQueue[id][i]
		if it.lentTo == 0 && it.heldBy == 0 && !it.notBefore.IsZero() {
			it.notBefore = time.Time{}
			waited = true
		}
	}
	if waited {
		h.signalWakes(id)
	}
}

// wakeText は、知らせ it を通り道に流す文（改行を受ける通り道には、AI 間メッセージを送り手の行と本文の行に分けて）
func wakeText(it wakeItem, lim WakeLimits) string {
	if lim.Breaks && it.kind == wakeMessage {
		return it.head + "\n" + it.body
	}
	return it.line
}

// takeCallLines は、参加者 id のキューから、呼び出しの結果で渡す行（参加の知らせのほか全部: AI 間メッセージ・常駐メッセージ・更新の頼み・AI ラリーの知らせ・
// 送った 1 通のキャンセルの知らせ・会話を空にする頼み）を取り出す。通り道に貸している物は残し（結果を待つ）、その後ろの物も残す（送った順に渡す）。
// もう要らない会話を空にする頼みと、どれも応えを待たなくなった伝言・マークの知らせと、役目を終えた催促（spent_notices.go）は捨てる。呼び出しの結果に載せた物を渡ったと確かめる参加者なら、載せた物もキューに残す（replied.go）。
// 参加の知らせは、呼び出しの結果の「参加しました」が兼ねるので捨てる（h.mu を持って呼ぶ）
func (h *Hub) takeCallLines(id string) []string {
	h.dropSpentNoticesLocked(id)
	var lines []string
	var kept []wakeItem
	now := time.Now()
	lent := false // 参加の知らせのほかに、貸している物があった
	for _, it := range h.wakeQueue[id] {
		answer := it.kind == wakeAccepted || it.kind == wakeDeclined || it.kind == wakeCancelled
		switch {
		case it.lentTo != 0 || lent:
			kept = append(kept, it)
			lent = lent || !answer
		case !it.replied.IsZero() || h.passesReplyHeld(id, it):
			kept = append(kept, it)
		case it.kind == wakeHandoff && h.handoffGone(it):
		case h.handoffWaits(it):
			kept = append(kept, it)
		case it.kind == wakeAwaiting && h.awaitedGone(it.awaited):
		case !answer:
			line := h.instructedHeld(it).line
			lines = append(lines, line)
			if h.holdRepliedHeld(id, &it, line, now) {
				kept = append(kept, it)
			}
		}
	}
	h.putWakesLocked(id, kept)
	return lines
}
