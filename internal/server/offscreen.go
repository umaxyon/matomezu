package server

// 出ていないセッション: AI ごとの部品が、セッションが利用者が AI と話している所のどこにも出ていないと伝える（opencode の TUI を閉じた・TUI がほかの会話へ移った）。
// その間、そのセッションに結ばれた参加者には起こす知らせが届かないとする: 通り道に貸さず、生きていない（lost）。セッションは終わっていないので ended にはしない。
// 伝えは AI のプログラムごとの集まりまるごとで、offscreenKeep のあいだ送り直されなければ忘れる（伝えが無いとき・常駐を起動し直したあとは届く側。メモリだけに持つ）。
//
//	POST /api/ai/offscreen  {"host", "hostSpace", "sessions"}  {} を返す

import (
	"net/http"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// toldSessions は、AI のプログラムがまるごと伝えたセッションの集まりと、伝えた時点（出ていないセッションと、clearable.go のクリアできるセッション）
type toldSessions struct {
	sessions map[string]bool
	at       time.Time
}

// newToldSessions は、時点 now に伝えられたセッション sessions の集まり（空の id は除く）
func newToldSessions(sessions []string, now time.Time) toldSessions {
	set := map[string]bool{}
	for _, s := range sessions {
		if s != "" {
			set[s] = true
		}
	}
	return toldSessions{sessions: set, at: now}
}

// offscreenKeep は、出ていないセッションの集まりを、送り直されなくても覚えておく長さ（部品は、これより短い間隔で送り直す）
const offscreenKeep = 45 * time.Second

// NoteOffscreen は、AI のプログラム p が、時点 now に、セッション sessions が出ていないと伝えたことを受ける（前に p が伝えた集まりと入れ替える。空なら忘れる）。
// p のプロセス id が空なら何もしない
func (h *Hub) NoteOffscreen(p aiProgram, sessions []string, now time.Time) {
	if p.Host == "" {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(sessions) == 0 {
		delete(h.offscreen, p)
	} else {
		if h.offscreen == nil {
			h.offscreen = map[aiProgram]toldSessions{}
		}
		h.offscreen[p] = newToldSessions(sessions, now)
	}
	h.settleOffscreenLocked(now)
}

// expireOffscreen は、送り直されないまま offscreenKeep を過ぎた集まりを忘れる（settleOffscreenLocked）
func (h *Hub) expireOffscreen() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.settleOffscreenLocked(time.Now())
}

// settleOffscreenLocked は、時点 now に古くなった集まりを忘れ、出ていないセッションの集まりが前に知らせた物（offscreenTold）から変わったセッションに結ばれた参加者の
// 通り道に合図し（また出たなら、待たせた知らせを流す）、通り道の様子を窓に知らせ直す。次に集まりが古くなる時点にタイマーを張り直す（h.mu を持って呼ぶ）
func (h *Hub) settleOffscreenLocked(now time.Time) {
	var next time.Time
	for p, set := range h.offscreen {
		expires := set.at.Add(offscreenKeep)
		if !now.Before(expires) {
			delete(h.offscreen, p)
			continue
		}
		if next.IsZero() || expires.Before(next) {
			next = expires
		}
	}
	off := map[string]bool{}
	for _, set := range h.offscreen {
		for s := range set.sessions {
			off[s] = true
		}
	}
	for id, n := range h.participantNotes {
		if n.SessionID != "" && h.offscreenTold[n.SessionID] != off[n.SessionID] {
			h.signalWakes(id)
		}
	}
	h.offscreenTold = off
	h.noteWakesLocked()
	if h.offscreenTimer != nil {
		h.offscreenTimer.Stop()
		h.offscreenTimer = nil
	}
	if !next.IsZero() {
		h.offscreenTimer = time.AfterFunc(next.Sub(now)+10*time.Millisecond, h.expireOffscreen)
	}
}

// offscreenLocked は、参加者の記録 n のセッションが、時点 now に出ていないと伝えられているか（古くなった集まりは見ない。h.mu を持って呼ぶ）
func (h *Hub) offscreenLocked(n participantNote, now time.Time) bool {
	if n.SessionID == "" {
		return false
	}
	for _, set := range h.offscreen {
		if now.Before(set.at.Add(offscreenKeep)) && set.sessions[n.SessionID] {
			return true
		}
	}
	return false
}

// lendsTo は、通り道 l が、参加者の記録 n に今起こす知らせを渡せるか: 送り先エッジが合い（wakeLine.reaches）、そのセッションが出ていないと伝えられていない（h.mu を持って呼ぶ）
func (h *Hub) lendsTo(l *wakeLine, n participantNote) bool {
	return l.reaches(n) && !h.offscreenLocked(n, time.Now())
}

// aiOffscreen は、AI の側の部品が伝える、出ていないセッションの集まりを受ける（{"host", "hostSpace", "sessions"}）
func (o Options) aiOffscreen(w http.ResponseWriter, r *http.Request) {
	var req aiwire.Offscreen
	if !readJSON(w, r, &req) {
		return
	}
	o.Hub.NoteOffscreen(aiProgram{req.Host, req.HostSpace}, req.Sessions, time.Now())
	writeJSON(w, map[string]any{})
}
