package server

import (
	"net/http"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// TakeWatchDue は、セッション session に結ばれた参加（要求）中の参加者に、起こす知らせの通り道があるかと、無い事を今伝えるかを答える。
// 伝えるのは、通り道が切れるごとに 1 度だけ（つながると noteWakesLocked が印を消す）。切れてすぐ（wakeLostGrace）は、つなぎ直すのを待つ
func (h *Hub) TakeWatchDue(session string) (aiwire.WatchDue, error) {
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
		if at, ok := h.wakeLostAt[s.ID]; h.watchTold[s.ID] || ok && time.Since(at) < wakeLostGrace {
			continue
		}
		if h.watchTold == nil {
			h.watchTold = map[string]bool{}
		}
		h.watchTold[s.ID] = true
		got.Due = true
	}
	return got, nil
}

// aiWatchDue は、AI のプログラムのフックが訊く、AI に watch を動かすよう伝えるか（TakeWatchDue）
func (o Options) aiWatchDue(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SessionID string `json:"sessionId"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	due, err := o.Hub.TakeWatchDue(req.SessionID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, due)
}
