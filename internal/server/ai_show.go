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

// showRefusal は、参加者 id の AI が show を頼んだときの断りの理由と文（参加が確定してワークルームに入っている AI なら、どちらも空）。
// プラグインが断る（ワークフローの守りなど）なら、理由 mail-instead と、そのプラグインの文
func (h *Hub) showRefusal(id string) (reason, detail string, err error) {
	if reason, detail := h.workroomRefusal(id,
		"only an AI whose request to join was accepted shows books on the user's screen (call join first)"); reason != "" {
		return reason, detail, nil
	}
	h.mu.Lock()
	room := h.actorOfParticipantHeld(id).Workroom
	h.mu.Unlock()
	text, plugin, err := h.engine.WorkroomShowRefusal(room, hubSource{h})
	if err != nil || text == "" {
		return "", "", err
	}
	return "mail-instead", pluginHostLine(plugin, text), nil
}
