package server

// 停滞: 生きている参加者のワークルームが作業中のまま、最後に呼ばれてから決まった長さが過ぎ、利用者を待っていない様子（決めるのは base の stall.ts）。
// 常駐は StallCheckEvery ごとに確かめ、様子を窓に知らせ（participantLive の Stalled）、停滞した AI に 1 度だけ知らせる。
// 知らせた覚えは、その AI が道具を使って動いたら消す（ターンが始まっただけでは消さない。知らせで起きて待つだけの AI に送り直さない）。
// 停滞を決めるのに要る、常駐だけが知る様子（利用者トリガートークのときの作業・最後にターンが始まった時刻）もここで持つ。どれも常駐だけが持つ記録で、起動し直すと消える

import (
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
)

// StallCheckEvery は、停滞を確かめる間隔
const StallCheckEvery = time.Minute

// stallNote は、参加者 1 人の停滞の様子と、決めるのに要る常駐だけが知る様子
type stallNote struct {
	stalled       bool            // 停滞している（窓に知らせた様子）
	noticed       bool            // 停滞を AI に知らせ、そのあと AI がまだ道具を使っていない
	talkedOn      *engine.WorkKey // 最後の利用者トリガートークのときの作業のレコード（作業中でなければ nil）
	turnStartedAt string          // 最後にターンが始まった時刻（RFC 3339。無ければ空）
}

// CheckStalls は、時点 now の参加者それぞれの停滞を確かめ、変わった様子を窓に知らせ、停滞した AI にまだ知らせていなければ知らせる
func (h *Hub) CheckStalls(now time.Time) error {
	records, err := h.records()
	if err != nil {
		return err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	occupant := h.occupants(records)
	seen := map[string]bool{}
	for room, p := range occupant {
		seen[p] = true
		alive, err := h.aliveLocked(p, now)
		if err != nil {
			return err
		}
		st := h.stalls[p]
		facts := engine.StallFacts{CalledAt: h.participantNotes[p].Called, Alive: alive, PendingApproval: h.hasPendingForLocked(p), TalkedOn: st.talkedOn, TurnStartedAt: st.turnStartedAt}
		stalled, notice, plugin, err := h.engine.WorkroomStall(room, facts, now, recordSource{h})
		if err != nil {
			return err
		}
		changed := stalled != st.stalled
		st.stalled = stalled
		if stalled && !st.noticed {
			st.noticed = true
			h.deliverHost(hostEnvelope{participant: p, text: notice, plugin: plugin})
		}
		h.setStallLocked(p, st)
		if changed {
			h.announceLive(p)
		}
	}
	// ワークルームにいない参加者の覚えは捨てる
	for p := range h.stalls {
		if !seen[p] {
			delete(h.stalls, p)
		}
	}
	return nil
}

// setStallLocked は、参加者 p の停滞の様子を st にする（h.mu を持って呼ぶ）
func (h *Hub) setStallLocked(p string, st stallNote) {
	if h.stalls == nil {
		h.stalls = map[string]stallNote{}
	}
	h.stalls[p] = st
}

// stallMovedLocked は、参加者 p が呼ばれた（動いた）ので、停滞を解いて窓に知らせる。usedTool は、AI が道具を使ったか（停滞を知らせた覚えも消す）（h.mu を持って呼ぶ）
func (h *Hub) stallMovedLocked(p string, usedTool bool) {
	st, ok := h.stalls[p]
	if !ok {
		return
	}
	was := st.stalled
	st.stalled = false
	if usedTool {
		st.noticed = false
	}
	h.stalls[p] = st
	if was {
		h.announceLive(p)
	}
}

// turnStartedLocked は、参加者 p のターンが時点 now に始まったことを覚える（h.mu を持って呼ぶ）
func (h *Hub) turnStartedLocked(p string, now time.Time) {
	st := h.stalls[p]
	st.turnStartedAt = now.UTC().Format(time.RFC3339Nano)
	h.setStallLocked(p, st)
	h.stallMovedLocked(p, false)
}

// userTalkedOnLocked は、ワークルーム room の参加者 p に利用者トリガートークがあったので、そのときの作業のレコードを覚える（h.mu を持って呼ぶ）
func (h *Hub) userTalkedOnLocked(p, room string) {
	key, err := h.engine.WorkroomWorkKey(room, recordSource{h})
	if err != nil {
		return
	}
	st := h.stalls[p]
	st.talkedOn = key
	h.setStallLocked(p, st)
}

// stalledLocked は、参加者 p が停滞しているか（窓に知らせた様子。h.mu を持って呼ぶ）
func (h *Hub) stalledLocked(p string) bool {
	return h.stalls[p].stalled
}

// hasPendingForLocked は、参加者 p へ届いた承認待ちの AI 間メッセージがあるか（h.mu を持って呼ぶ）
func (h *Hub) hasPendingForLocked(p string) bool {
	for _, m := range h.pending {
		if m.Receiver == p {
			return true
		}
	}
	return false
}
