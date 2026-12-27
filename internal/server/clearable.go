package server

// クリアできるセッション: 会話のクリアを、会話を出している画面がする AI のプログラムでは、画面の無い会話はクリアできない。その部品は、起こす知らせの通り道で
// clearListed を名乗り（WakeLimits.ClearListed）、今クリアできるセッションの集まりをまるごと伝える。常駐は、そのセッションだけが会話のクリアを名乗ったとする（refreshModesLocked）。
// 伝えはメモリだけに持ち、clearableKeep のあいだ送り直されなければ忘れる（伝えが無いとき・常駐を起動し直したあとは、名乗っていない側。offscreen.go とは逆）。
// 受けたあとで集まりから外れた頼みは止めない: 部品に渡し、できなければ部品が失敗を返す（止めると、頼みが残ったまま AI に何も伝わらない）
//
//	POST /api/ai/clearable  {"host", "hostSpace", "sessions"}  {} を返す

import (
	"net/http"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// clearableKeep は、クリアできるセッションの集まりを、送り直されなくても覚えておく長さ（部品は、これより短い間隔で送り直す）
const clearableKeep = 45 * time.Second

// NoteClearable は、AI のプログラム p が、時点 now に、セッション sessions の会話のクリアができると伝えたことを受ける（前に p が伝えた集まりと入れ替える。空なら忘れる）。
// p のプロセス id が空なら何もしない
func (h *Hub) NoteClearable(p aiProgram, sessions []string, now time.Time) {
	if p.Host == "" {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(sessions) == 0 {
		delete(h.clearable, p)
	} else {
		if h.clearable == nil {
			h.clearable = map[aiProgram]toldSessions{}
		}
		h.clearable[p] = newToldSessions(sessions, now)
	}
	h.settleClearableLocked(now)
}

// settleClearableLocked は、時点 now に古くなった集まりを忘れ、参加者の受けられるやり方を窓に知らせ直す。次に集まりが古くなる時点にタイマーを張り直す（h.mu を持って呼ぶ）
func (h *Hub) settleClearableLocked(now time.Time) {
	var next time.Time
	for p, set := range h.clearable {
		expires := set.at.Add(clearableKeep)
		if !now.Before(expires) {
			delete(h.clearable, p)
			continue
		}
		if next.IsZero() || expires.Before(next) {
			next = expires
		}
	}
	h.noteWakesLocked()
	for id := range h.wakeQueue {
		h.signalWakes(id) // クリアできるまで待たせた頼みを流す（handoffWaits）
	}
	if h.clearableTimer != nil {
		h.clearableTimer.Stop()
		h.clearableTimer = nil
	}
	if !next.IsZero() {
		h.clearableTimer = time.AfterFunc(next.Sub(now)+10*time.Millisecond, func() {
			h.mu.Lock()
			defer h.mu.Unlock()
			h.settleClearableLocked(time.Now())
		})
	}
}

// clearableLocked は、AI のプログラム p が、時点 now に、セッション session の会話のクリアができると伝えているか（古くなった集まりは見ない。h.mu を持って呼ぶ）
func (h *Hub) clearableLocked(p aiProgram, session string, now time.Time) bool {
	for q, set := range h.clearable {
		if q.is(p) && now.Before(set.at.Add(clearableKeep)) && set.sessions[session] {
			return true
		}
	}
	return false
}

// clearUntoldLocked は、参加者 id に届く通り道が、クリアできるセッションを伝えると名乗っていて、参加者のセッションがまだ伝えられていないか
// （常駐を起動し直した直後・画面が閉じている間。あとでクリアできるようになりうる。h.mu を持って呼ぶ）
func (h *Hub) clearUntoldLocked(id string) bool {
	n := h.participantNotes[id]
	for l := range h.wakeLines {
		if l.limits.ClearListed && slices.Contains(l.limits.Refresh, aiwire.RefreshClear) && h.lendsTo(l, n) &&
			!h.clearableLocked(l.program, n.SessionID, time.Now()) {
			return true
		}
	}
	return false
}

// aiClearable は、AI の側の部品が伝える、クリアできるセッションの集まりを受ける（{"host", "hostSpace", "sessions"}）
func (o Options) aiClearable(w http.ResponseWriter, r *http.Request) {
	var req aiwire.Clearable
	if !readJSON(w, r, &req) {
		return
	}
	o.Hub.NoteClearable(aiProgram{req.Host, req.HostSpace}, req.Sessions, time.Now())
	writeJSON(w, map[string]any{})
}
