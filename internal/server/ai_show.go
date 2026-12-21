package server

// AI の show（POST /api/ai/show）: ブックかページを利用者の画面に出す

import (
	"errors"
	"net/http"
)

func (o Options) aiShow(w http.ResponseWriter, r *http.Request) {
	var req Show
	if !readJSON(w, r, &req) {
		return
	}
	if refusal := o.Hub.fullStrings(&req.Book, &req.Page, &req.Binder); refusal != "" {
		writeJSON(w, map[string]any{"ok": false, "reason": "ambiguous-id", "detail": refusal})
		return
	}
	o.waitLatest()
	reason, detail, err := o.Hub.showRefusal(participantOf(r))
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if reason != "" {
		writeJSON(w, map[string]any{"ok": false, "reason": reason, "detail": detail})
		return
	}
	err = o.Hub.Show(req)
	opened := false
	if errors.Is(err, ErrNoWindow) && o.Open != nil {
		if open := o.openScreen(); open != nil {
			writeJSON(w, map[string]any{"ok": false, "reason": "no-browser", "detail": open.Error(), "url": o.URL})
			return
		}
		wait := o.Wait
		if wait == 0 {
			wait = windowWait
		}
		opened = true
		if o.Hub.WaitWindow(wait) {
			err = o.Hub.Show(req)
		}
	}
	if err != nil {
		writeJSON(w, map[string]any{"ok": false, "reason": err.Error(), "url": o.URL})
		return
	}
	writeJSON(w, map[string]any{"ok": true, "opened": opened})
}
