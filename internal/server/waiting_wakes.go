package server

// 未配達のメッセージ（AI 未達）: 起こす知らせのキューに溜まったまま、AI に渡せない物。その数を participantLive の WaitingWakes で窓に知らせる（参加者リストの鳥の右下に出す）。
// 渡せないのは、通り道が会話が動くまで渡せないと答えた（WakeHeld）とき（その後ろの物も流さないので、キューの全部）と、
// 参加者に届く通り道が無い（none）・切れたまま戻らない（lost）とき。どれも、利用者がその AI に話しかけて会話が動けば渡る。
// 通り道が切れてから lost になるまでの猶予の間（つなぎ直している間）・準備中の参加者・会話が終わった（ended）参加者と、呼び出しの返事に載せた物は数えない

import (
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
)

// waitingWakesLocked は、参加者 id の未配達のメッセージ（AI 未達）の数（joined は受け入れ済みの参加者の id。h.mu を持って呼ぶ）
func (h *Hub) waitingWakesLocked(id string, now time.Time, joined map[string]bool) int {
	q := h.wakeQueue[id]
	if len(q) == 0 || !h.participantNotes[id].ready() {
		return 0
	}
	switch h.wakeStateLocked(id, now) {
	case engine.WakeEnded:
		return 0
	case engine.WakeReaches:
		held := false
		for _, it := range q {
			if it.heldBy != 0 {
				held = true
				break
			}
		}
		if !held {
			return 0
		}
	case engine.WakeNone:
		if _, ok := h.wakeLostAt[id]; ok {
			return 0
		}
	}
	n := 0
	for _, it := range q {
		if it.replied.IsZero() && !h.stale(it, joined) {
			n++
		}
	}
	return n
}

// noteWaitingWakesLocked は、参加者 ids の未配達のメッセージ（AI 未達）の数が窓に知らせた数と違えば、様子を知らせ直す（h.mu を持って呼ぶ）
func (h *Hub) noteWaitingWakesLocked(ids ...string) {
	if len(ids) == 0 {
		return
	}
	joined, now := h.joinedParticipantsHeld(), time.Now()
	for _, id := range ids {
		if h.waitingWakesLocked(id, now, joined) != h.waitingShown[id] {
			h.announceLive(id)
		}
	}
}
