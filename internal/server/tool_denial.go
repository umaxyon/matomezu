package server

// 自動判定の断り: AI のプログラムの自動の判定（Claude Code の自動モードなど）がツールの使用を断ると、フックが POST /api/ai/tool-denied で知らせる。
// AI が、断られたツールを最後にターンを終えたら、断られて止まったとする（ターンの終わりの知らせの lastTools と突き合わせる）。利用者を待っている様子の 1 つで、
// 停滞・催促・会話のクリアの頼みを止め、窓に、止まった断りの並び（tool-denials。中身は載せない）を知らせる。
// 中身は、ダイアログを開いた窓が GET /api/tool-denials/{id} で読む。画面からは許せない（許すのは AI のプログラムの側）。
//
//   - 親の会話がツールを使い終えたら、止まっていないとする（サブエージェントのツールと、知らせでターンが始まっただけでは変えない）
//   - 利用者が話しかけたか、窓で印を消した（POST /api/tool-denials/dismiss）か、ほかのツールを最後にターンが終わったか、別の会話に結び直されたか、同じ会話のまま空になったら、断りを忘れる
//
// 常駐だけが持つ記録で、起動し直すと消える

import (
	"cmp"
	"net/http"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// toolDenialsMax は、参加者 1 人について覚えておく断りの数の上限（1 つのターンの中で断られ続けたとき、古い物から忘れる）
const toolDenialsMax = 20

// toolDenial は、断られたツールの使用 1 回
type toolDenial struct {
	id     string
	at     time.Time
	call   aiwire.PermissionCall
	reason string
}

// ToolDenialNote は、断られて止まった参加者の、その断り 1 件（窓に知らせる形。中身は載せない）
type ToolDenialNote struct {
	ID          string `json:"id"`
	Participant string `json:"participant"`
	At          string `json:"at"`
}

// deniedLocked は、参加者 p が断られて止まっている断り（止まっていなければ nil。h.mu を持って呼ぶ）
func (h *Hub) deniedLocked(p string) *toolDenial {
	return h.stalls[p].stoppedOn
}

// toolDenialsLocked は、断られて止まった参加者の断りの並び（古い順。h.mu を持って呼ぶ）
func (h *Hub) toolDenialsLocked() []ToolDenialNote {
	out := []ToolDenialNote{}
	for p := range h.stalls {
		if d := h.deniedLocked(p); d != nil {
			out = append(out, ToolDenialNote{ID: d.id, Participant: p, At: d.at.UTC().Format(time.RFC3339Nano)})
		}
	}
	slices.SortFunc(out, func(a, b ToolDenialNote) int { return cmp.Or(cmp.Compare(a.At, b.At), cmp.Compare(a.ID, b.ID)) })
	return out
}

// toolDenialsChangedLocked は、止まった断りが変わったことを窓に知らせる（h.mu を持って呼ぶ）
func (h *Hub) toolDenialsChangedLocked() {
	h.broadcast("tool-denials", h.toolDenialsLocked())
}

// setDeniedLocked は、参加者 p の覚えている断りを denials に、止まった断りを at（止まっていなければ nil）にする（h.mu を持って呼ぶ）
func (h *Hub) setDeniedLocked(p string, denials []*toolDenial, at *toolDenial) {
	st, ok := h.stalls[p]
	if !ok && len(denials) == 0 {
		return
	}
	was, stalled := st.stoppedOn, st.stalled
	st.denials, st.stoppedOn = denials, at
	if at != nil {
		st.stalled = false
	}
	h.setStallLocked(p, st)
	if stalled != st.stalled {
		h.announceLive(p)
	}
	if was != at {
		h.toolDenialsChangedLocked()
	}
}

// deniedMovedLocked は、参加者 p の AI が親の会話でツールを使い終えたので、止まっていないとする。断りは覚えたまま（h.mu を持って呼ぶ）
func (h *Hub) deniedMovedLocked(p string) {
	h.setDeniedLocked(p, h.stalls[p].denials, nil)
}

// forgetDenialsLocked は、参加者 p の断りを忘れる（h.mu を持って呼ぶ）
func (h *Hub) forgetDenialsLocked(p string) {
	h.setDeniedLocked(p, nil, nil)
}

// turnEndedOnLocked は、参加者 p のターンが、呼び出し lastTools を最後のツールに終わったことを受ける: その中に断りがあれば止まったとし、無ければ断りを忘れる（h.mu を持って呼ぶ）
func (h *Hub) turnEndedOnLocked(p string, lastTools []string) {
	for _, d := range slices.Backward(h.stalls[p].denials) {
		if slices.Contains(lastTools, d.id) {
			h.setDeniedLocked(p, []*toolDenial{d}, d)
			return
		}
	}
	h.forgetDenialsLocked(p)
}

// HeardToolDenied は、フックが時点 now に知らせた断りを、そのセッションに結ばれた参加者に覚える（同じ呼び出しは 1 つ）
func (h *Hub) HeardToolDenied(told aiwire.ToolDenied, now time.Time) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for p, n := range h.participantNotes {
		if n.SessionID != told.SessionID || !n.ready() {
			continue
		}
		st := h.stalls[p]
		if slices.ContainsFunc(st.denials, func(d *toolDenial) bool { return d.id == told.ID }) {
			continue
		}
		denials := append(slices.Clone(st.denials), &toolDenial{id: told.ID, at: now, call: told.Call, reason: told.Reason})
		h.setDeniedLocked(p, denials[max(0, len(denials)-toolDenialsMax):], st.stoppedOn)
	}
}

// findDenialLocked は、止まった断り id と、その参加者（無ければ d が nil。h.mu を持って呼ぶ）
func (h *Hub) findDenialLocked(id string) (d *toolDenial, participant string) {
	for p := range h.stalls {
		if d := h.deniedLocked(p); d != nil && d.id == id {
			return d, p
		}
	}
	return nil, ""
}

// aiToolDenied は、フックの知らせ（aiwire.ToolDenied）を受ける
func (o Options) aiToolDenied(w http.ResponseWriter, r *http.Request) {
	var req aiwire.ToolDenied
	if !readJSON(w, r, &req) {
		return
	}
	if req.SessionID == "" || req.ID == "" {
		http.Error(w, "the body must have sessionId and id", http.StatusBadRequest)
		return
	}
	o.Hub.HeardToolDenied(req, time.Now())
	writeJSON(w, map[string]any{})
}

// toolDenial は、窓に断りの中身を返す（{"ok": true, "call", "why"}。もう止まっていなければ {"ok": false, "reason": "not-pending"}）
func (o Options) toolDenial(w http.ResponseWriter, r *http.Request) {
	o.Hub.mu.Lock()
	d, _ := o.Hub.findDenialLocked(r.PathValue("id"))
	o.Hub.mu.Unlock()
	if d == nil {
		writeJSON(w, map[string]any{"ok": false, "reason": "not-pending"})
		return
	}
	writeJSON(w, map[string]any{"ok": true, "call": d.call, "why": d.reason})
}

// dismissToolDenial は、窓で利用者が断り {"id"} の印を消したことを受ける（もう止まっていなければ何もしない）
func (o Options) dismissToolDenial(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID string `json:"id"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	o.Hub.mu.Lock()
	if d, p := o.Hub.findDenialLocked(req.ID); d != nil {
		o.Hub.forgetDenialsLocked(p)
	}
	o.Hub.mu.Unlock()
	writeJSON(w, map[string]any{"ok": true})
}
