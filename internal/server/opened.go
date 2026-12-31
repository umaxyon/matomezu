package server

// 開いている会話: AI ごとの部品が、AI のプログラムが今開いている会話を伝える（Codex の会話を開き直しただけでは、最初のターンまでフックが来ない）。
// その会話に結ばれた参加者で、届く起こす知らせの通り道の無い者の送り先エッジを、その AI のプログラムに移す。
// 会話を結び直すことはしない（1 つのプロセスがいくつもの会話を持つ AI のプログラムがある）。
//
//	POST /api/ai/opened  本文は aiwire.Opened。{} を返す

import (
	"net/http"
	"reflect"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// NoteOpened は、AI のプログラム p が今セッション sessions を開いていると伝えたことを受ける。終わったと見ていた会話なら、その印を消す。
// endWithHost なら、会話は p のプロセスと一緒に終わる（p のプロセス id が空なら何もしない）
func (h *Hub) NoteOpened(p aiProgram, sessions []string, endWithHost bool) error {
	if p.Host == "" {
		return nil
	}
	records, err := h.records()
	if err != nil {
		return err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	changed := false
	for _, s := range records {
		before := h.participantNotes[s.ID]
		if !s.sitting() || before.SessionID == "" || !slices.Contains(sessions, before.SessionID) {
			continue
		}
		h.wakeStateLocked(s.ID, time.Now()) // 会話が終わっていれば、終わった印を付ける
		current := h.participantNotes[s.ID]
		if endWithHost && current.keepsProgram(p) {
			continue
		}
		h.followHost(s.ID, before.SessionID, p, true)
		n := h.participantNotes[s.ID]
		if !p.is(n.wakeTarget()) {
			// Windows で会話だけを名乗る通り道が先に届いたときは、送り先を残してクリアを見分ける本体だけを補う。
			if !endWithHost || n.WakeSession != n.SessionID || (!n.Ended && n.WakeHost != "") || !h.sessionOnlyReach(s.ID, n) {
				continue
			}
			n.Host, n.HostSpace = p.Host, p.Space
		}
		if n.Ended {
			n.SessionPid, n.SessionPidSpace, n.Ended = "", "", false
		}
		if endWithHost && n.SessionPid == "" {
			n.SessionPid, n.SessionPidSpace = p.Host, p.Space
		}
		h.participantNotes[s.ID] = n
		if !reflect.DeepEqual(n, before) {
			changed = true
			h.signalWakes(s.ID)
		}
	}
	if !changed {
		return nil
	}
	h.noteWakesLocked()
	return h.putParticipantNotes()
}

// sessionOnlyReach は、参加者に届く通り道があり、どれもプロセス id を持たず今の会話を名乗るか（h.mu を持って呼ぶ）
func (h *Hub) sessionOnlyReach(id string, n participantNote) bool {
	found := false
	for l := range h.wakeLines {
		if !h.lendsTo(l, n) || h.wakeAbsent[id][l.id] {
			continue
		}
		if l.program.Host != "" || l.session != n.SessionID {
			return false
		}
		found = true
	}
	return found
}

// aiOpened は、AI の側の部品が伝える、AI のプログラムが今開いている会話を受ける
func (o Options) aiOpened(w http.ResponseWriter, r *http.Request) {
	var req aiwire.Opened
	if !readJSON(w, r, &req) {
		return
	}
	if err := o.Hub.NoteOpened(aiProgram{Host: req.Host, Space: req.HostSpace}, req.Sessions, req.EndWithHost); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{})
}
