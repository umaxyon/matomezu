package server

// 未配達のメッセージ（AI 未達）: 起こす知らせのキューに溜まったまま、AI に渡せない物。その数を participantLive の WaitingWakes で窓に知らせる（参加者リストの鳥の右下に出す）。
// 渡せないのは、通り道が会話が動くまで渡せないと答えた（WakeHeld）とき（その後ろの物も流さないので、キューの全部）と、
// 決まり文で起こした AI が、MCP 公開ツールを呼ばずにターンを終えた（unread）ときと、起こしてから wakeUnreadAfter たっても受け取らないときのその物と、
// 参加者に届く通り道が無い（none）・切れたまま戻らない（lost）とき。どれも、利用者がその AI に話しかけて会話が動けば渡る。
// 通り道が切れてから lost になるまでの猶予の間（つなぎ直している間）・準備中の参加者・会話が終わった（ended）参加者と、呼び出しの返事に載せた物は数えない

import (
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
)

// wakeUnreadAfter は、決まり文で起こした AI が中身を受け取らなければ、ターンの終わりを聞いていなくても未配達と数えるまでの間（フックが止まっている・常駐を起動し直している間に終わった、などで、終わりを聞けないことがある）
const wakeUnreadAfter = 5 * time.Minute

// unreceived は、決まり文で起こしたのに、now に受け取られていないと見る物か
func (it wakeItem) unreceived(now time.Time) bool {
	return it.unread || !it.wokenAt.IsZero() && now.Sub(it.wokenAt) >= wakeUnreadAfter
}

// waitingWakesLocked は、参加者 id の未配達のメッセージ（AI 未達）の数（joined は受け入れ済みの参加者の id。h.mu を持って呼ぶ）
func (h *Hub) waitingWakesLocked(id string, now time.Time, joined map[string]bool) int {
	q := h.wakeQueue[id]
	if len(q) == 0 || !h.participantNotes[id].ready() {
		return 0
	}
	unreadOnly := false
	switch h.wakeStateLocked(id, now) {
	case engine.WakeEnded:
		return 0
	case engine.WakeReaches:
		// 会話が動くまで渡せない物があれば全部、無ければ、起こしたのに受け取られなかった物だけ
		unreadOnly = !slices.ContainsFunc(q, func(it wakeItem) bool { return it.heldBy != 0 })
	case engine.WakeNone:
		if _, ok := h.wakeLostAt[id]; ok {
			return 0
		}
	}
	n := 0
	for _, it := range q {
		if it.replied.IsZero() && (it.unreceived(now) || !unreadOnly) && !h.stale(it, joined) {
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
