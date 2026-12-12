package server

// 出ていないセッション: AI ごとの部品が、セッションが利用者と AI が話している所（AI の UI）のどこにも出ていないと伝える（opencode の TUI を閉じた・TUI がほかの会話へ移った）。
// その間、そのセッションに結ばれた参加者には起こす知らせが届かないとする: 通り道に貸さず、生きていない（lost）。セッションは終わっていないので ended にはしない。
// 伝えは AI のプログラムごとの集まりまるごとで、offscreenKeep のあいだ送り直されなければ忘れる（伝えが無いとき・常駐を起動し直したあとは届く側。メモリだけに持つ）。
//
//	POST /api/ai/offscreen  {"host", "hostSpace", "sessions"}  {} を返す

import (
	"net/http"
	"time"
)

// offscreenSet は、AI のプログラムが伝えた、出ていないセッションの集まりと、伝えた時点
type offscreenSet struct {
	sessions map[string]bool
	at       time.Time
}

// offscreenKeep は、出ていないセッションの集まりを、送り直されなくても覚えておく長さ（部品は、これより短い間隔で送り直す）
const offscreenKeep = 45 * time.Second

// NoteOffscreen は、AI のプログラム p が、時点 now に、セッション sessions が出ていないと伝えたことを受ける（前に p が伝えた集まりと入れ替える。空なら忘れる）。
// p のプロセス id が空なら何もしない。出ているかの変わった参加者の通り道に合図し、窓に知らせる
func (h *Hub) NoteOffscreen(p aiProgram, sessions []string, now time.Time) {
	if p.Host == "" {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	before := h.offscreenSessionsLocked(now)
	if len(sessions) == 0 {
		delete(h.offscreen, p)
	} else {
		set := map[string]bool{}
		for _, s := range sessions {
			if s != "" {
				set[s] = true
			}
		}
		if h.offscreen == nil {
			h.offscreen = map[aiProgram]offscreenSet{}
		}
		h.offscreen[p] = offscreenSet{sessions: set, at: now}
		time.AfterFunc(offscreenKeep+time.Second, h.expireOffscreen)
	}
	h.offscreenChangedLocked(before, now)
}

// expireOffscreen は、送り直されないまま offscreenKeep を過ぎた集まりを忘れ、出ているかの変わった参加者を知らせる
func (h *Hub) expireOffscreen() {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := time.Now()
	before := h.offscreenSessionsLocked(now.Add(-time.Second))
	h.offscreenChangedLocked(before, now)
}

// offscreenSessionsLocked は、時点 now に覚えている、出ていないセッションの集まり。古くなった集まりは忘れる（h.mu を持って呼ぶ）
func (h *Hub) offscreenSessionsLocked(now time.Time) map[string]bool {
	all := map[string]bool{}
	for p, set := range h.offscreen {
		if now.Sub(set.at) > offscreenKeep {
			delete(h.offscreen, p)
			continue
		}
		for s := range set.sessions {
			all[s] = true
		}
	}
	return all
}

// offscreenChangedLocked は、出ていないセッションの集まりが before から変わったセッションに結ばれた参加者の通り道に合図し（また出たなら、待たせた知らせを流す）、
// 通り道の様子を窓に知らせ直す（h.mu を持って呼ぶ）
func (h *Hub) offscreenChangedLocked(before map[string]bool, now time.Time) {
	after := h.offscreenSessionsLocked(now)
	for id, n := range h.participantNotes {
		if n.SessionID != "" && before[n.SessionID] != after[n.SessionID] {
			h.signalWakes(id)
		}
	}
	h.noteWakesLocked()
}

// offscreenLocked は、参加者の記録 n のセッションが、出ていないと伝えられているか（h.mu を持って呼ぶ）
func (h *Hub) offscreenLocked(n participantNote) bool {
	if n.SessionID == "" {
		return false
	}
	now := time.Now()
	for _, set := range h.offscreen {
		if now.Sub(set.at) <= offscreenKeep && set.sessions[n.SessionID] {
			return true
		}
	}
	return false
}

// lendsTo は、通り道 l が、参加者の記録 n に今起こす知らせを渡せるか: 送り先エッジが合い（wakeLine.reaches）、そのセッションが出ていないと伝えられていない（h.mu を持って呼ぶ）
func (h *Hub) lendsTo(l *wakeLine, n participantNote) bool {
	return l.reaches(n) && !h.offscreenLocked(n)
}

// aiOffscreen は、AI の側の部品が伝える、出ていないセッションの集まりを受ける（{"host", "hostSpace", "sessions"}）
func (o Options) aiOffscreen(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Host      string   `json:"host"`
		HostSpace string   `json:"hostSpace"` // host が通じるプロセス id の範囲の印
		Sessions  []string `json:"sessions"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	o.Hub.NoteOffscreen(aiProgram{req.Host, req.HostSpace}, req.Sessions, time.Now())
	writeJSON(w, map[string]any{})
}
