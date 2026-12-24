package server

import (
	"net/http"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// watchToldEvery は、通り道が無いままの会話の AI に、watch を動かすよう伝え直すまでの間（AI が聞き流しても、watch の起動に失敗しても、切れたままにしない）
const watchToldEvery = 10 * time.Minute

// TakeWatchDue は、セッション session に結ばれた参加（要求）中の参加者に、起こす知らせの通り道があるかと、無い事を今伝えるかを答える。
// 切れたままなら watchToldEvery ごとに、利用者が話しかけたとき（talked）は毎回、伝え直す（つながると noteWakesLocked が、会話が移ると carrySession が、伝えた時点を消す）。切れてすぐ（wakeLostGrace）は、つなぎ直すのを待つ
func (h *Hub) TakeWatchDue(session string, talked bool) (aiwire.WatchDue, error) {
	if session == "" {
		return aiwire.WatchDue{}, nil
	}
	records, err := h.records()
	if err != nil {
		return aiwire.WatchDue{}, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	var got aiwire.WatchDue
	for _, s := range records {
		n := h.participantNotes[s.ID]
		if !s.sitting() || !n.ready() || n.SessionID != session {
			continue
		}
		if h.wakeReachLocked(s.ID) == engine.WakeReaches {
			got.Reaches = true
			continue
		}
		if time.Since(h.wakeLostAt[s.ID]) < wakeLostGrace || (!talked && time.Since(h.watchToldAt[s.ID]) < watchToldEvery) {
			continue
		}
		if h.watchToldAt == nil {
			h.watchToldAt = map[string]time.Time{}
		}
		h.watchToldAt[s.ID] = time.Now()
		got.Due = true
	}
	return got, nil
}

// aiWatchDue は、AI のプログラムのフックが訊く、AI に watch を動かすよう伝えるか（TakeWatchDue）
func (o Options) aiWatchDue(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SessionID string `json:"sessionId"`
		Talked    bool   `json:"talked"` // 利用者が話しかけたターンの始まりか
	}
	if !readJSON(w, r, &req) {
		return
	}
	due, err := o.Hub.TakeWatchDue(req.SessionID, req.Talked)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, due)
}
