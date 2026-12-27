package server

// 許可の問い: 許可を求めている印の上げ下げ（permissionAskedLocked・permissionAnsweredLocked）と、画面から答える口。AI のプログラムがツールの使用の許可を利用者に求めたフックが、続けて POST /api/ai/permission-wait で利用者の答えを待つ。
// 待っているフックは、許可を求めているツールの覚え（stallNote の askingTools）が持つ。常駐を起動し直すと消え、どこにも書かない。
// 窓には、答えられる許可の問いの並び（PermissionAsk。中身は載せない）を permission-asks で知らせ、中身はダイアログを開いた窓が GET /api/permission-asks/{id} で読む。
// 答えるのは窓だけ（POST /api/permission-asks/answer。画面 cookie が要り、アクションにはしない）。
//
// 待ちの終わりと、許可の問いの終わりは別:
//   - 利用者が窓か端末で答えた・ツールを使い終えた・ターンが始まった・終わったら、両方が終わる（permissionAnsweredLocked・turnStartedLocked）
//   - フックが待つのをやめた（時間切れ・端末に任せる・切れた）・窓が 1 つも無い・参加者が別の会話に移ったら、待ちだけが終わる。
//     許可の問いは端末に残っているので、許可待ちの印は下ろさない

import (
	"cmp"
	"crypto/rand"
	"encoding/hex"
	"maps"
	"net/http"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// permissionCheckEvery は、待つ間に、窓があるか・参加者が同じ会話に居るかを確かめる間
const permissionCheckEvery = 2 * time.Second

// permissionWait は、利用者の答えを待っているフック 1 つ
type permissionWait struct {
	id      string
	session string
	at      time.Time
	call    aiwire.PermissionCall
	// done は、待ちの結末を 1 度だけ受ける（利用者が窓で答えたらその答え、ほかで終わったなら空）
	done chan aiwire.PermissionAnswer
}

// PermissionAsk は、窓で答えられる許可の問い 1 件（窓に知らせる形。中身は載せない）
type PermissionAsk struct {
	ID          string `json:"id"`
	Participant string `json:"participant"`
	At          string `json:"at"`
}

// permissionAsksLocked は、窓で答えられる許可の問いの並び（古い順。h.mu を持って呼ぶ）
func (h *Hub) permissionAsksLocked() []PermissionAsk {
	type item struct {
		ask PermissionAsk
		at  time.Time
	}
	var items []item
	for p, st := range h.stalls {
		for _, waits := range st.askingTools {
			for _, w := range waits {
				items = append(items, item{PermissionAsk{ID: w.id, Participant: p, At: w.at.UTC().Format(time.RFC3339Nano)}, w.at})
			}
		}
	}
	slices.SortFunc(items, func(a, b item) int { return cmp.Or(a.at.Compare(b.at), cmp.Compare(a.ask.ID, b.ask.ID)) })
	out := make([]PermissionAsk, 0, len(items))
	for _, it := range items {
		out = append(out, it.ask)
	}
	return out
}

// permissionAsksChangedLocked は、変わった許可の問いの並びを窓に知らせる（h.mu を持って呼ぶ）
func (h *Hub) permissionAsksChangedLocked() {
	h.broadcast("permission-asks", h.permissionAsksLocked())
}

// endWaitsLocked は、窓での答えを待つ waits を、答えの無いまま終える（h.mu を持って呼ぶ。覚えから外すのと、窓に知らせるのは呼ぶ側）
func endWaitsLocked(waits []*permissionWait) {
	for _, w := range waits {
		w.done <- aiwire.PermissionAnswer{}
	}
}

// endAllWaitsLocked は、待っているフックを全部終える（常駐を止めるとき。許可の問いは端末に残る。h.mu を持って呼ぶ）
func (h *Hub) endAllWaitsLocked() {
	for _, st := range h.stalls {
		for tool, waits := range st.askingTools {
			endWaitsLocked(waits)
			st.askingTools[tool] = nil
		}
	}
}

// findWaitLocked は、待ち id と、それを持つ参加者とツールの鍵（無ければ w が nil。h.mu を持って呼ぶ）
func (h *Hub) findWaitLocked(id string) (w *permissionWait, participant, tool string) {
	for p, st := range h.stalls {
		for k, waits := range st.askingTools {
			for _, w := range waits {
				if w.id == id {
					return w, p, k
				}
			}
		}
	}
	return nil, "", ""
}

// startPermissionWait は、セッション sessionID のフックが、鍵 tool のツールの許可の問いに利用者が窓で答えるのを待ち始める。
// 参加が確定した参加者のセッションでない・答えられる窓が無い・その問いがもう終わった・鍵が無い（どの問いか分からない）なら nil
func (h *Hub) startPermissionWait(sessionID, tool string, call aiwire.PermissionCall, now time.Time) *permissionWait {
	if sessionID == "" || tool == "" || h.noAnsweringWindow(now) {
		return nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for p, n := range h.participantNotes {
		st := h.stalls[p]
		waits, asking := st.askingTools[tool]
		if n.SessionID != sessionID || !n.ready() || !asking {
			continue
		}
		id := make([]byte, 12)
		_, _ = rand.Read(id)
		w := &permissionWait{id: hex.EncodeToString(id), session: sessionID, at: now, call: call, done: make(chan aiwire.PermissionAnswer, 1)}
		st.askingTools[tool] = append(slices.Clone(waits), w)
		h.permissionAsksChangedLocked()
		return w
	}
	return nil
}

// leavePermissionWait は、フックの待ち w だけを終える。許可の問いは端末に残るので、許可待ちの印は下ろさない（もう終わっていれば何もしない）
func (h *Hub) leavePermissionWait(w *permissionWait) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if found, p, tool := h.findWaitLocked(w.id); found != nil {
		asking := h.stalls[p].askingTools
		asking[tool] = without(asking[tool], w)
		h.permissionAsksChangedLocked()
	}
}

// without は、waits から w を除いた並び
func without(waits []*permissionWait, w *permissionWait) []*permissionWait {
	return slices.DeleteFunc(slices.Clone(waits), func(x *permissionWait) bool { return x == w })
}

// permissionWaitHolds は、待ち w を続けてよいか（答えられる窓があり、参加者がまだ同じ会話に居る）
func (h *Hub) permissionWaitHolds(w *permissionWait, now time.Time) bool {
	if h.noAnsweringWindow(now) {
		return false
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	found, p, _ := h.findWaitLocked(w.id)
	return found != nil && h.participantNotes[p].SessionID == w.session
}

// AnswerPermission は、許可の問い id に、利用者が窓で answer と答えたとして、待っているフックに渡す（もう待っていなければ false）。
// 同じ鍵の問いが並んでいれば、答えた 1 件だけを終える。AI はまた動くので、呼ばれたとして数える（端末で答えたときと同じ）
func (h *Hub) AnswerPermission(id string, answer aiwire.PermissionAnswer, now time.Time) (bool, error) {
	records, err := h.records()
	if err != nil {
		return false, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	w, p, tool := h.findWaitLocked(id)
	if w == nil {
		return false, nil
	}
	w.done <- answer
	// 先に覚えから外す（permissionAnsweredLocked は、残っている待ちを答えの無いまま終える）
	left := without(h.stalls[p].askingTools[tool], w)
	h.stalls[p].askingTools[tool] = left
	h.permissionAsksChangedLocked()
	if len(left) == 0 {
		h.permissionAnsweredLocked(p, tool)
	}
	if h.calledByToolLocked(records, p, now) {
		return true, h.putParticipantNotes()
	}
	return true, nil
}

// permissionCall は、許可の問い id の中身（もう待っていなければ ok が偽）
func (h *Hub) permissionCall(id string) (call aiwire.PermissionCall, ok bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	w, _, _ := h.findWaitLocked(id)
	if w == nil {
		return call, false
	}
	return w.call, true
}

// aiPermissionWait は、フックの頼み（aiwire.PermissionWait）を受け、利用者が窓で答えるまで待って、答え（aiwire.PermissionAnswer。窓で答えなければ空）を返す
func (o Options) aiPermissionWait(w http.ResponseWriter, r *http.Request) {
	var req aiwire.PermissionWait
	if !readJSON(w, r, &req) {
		return
	}
	wait := o.Hub.startPermissionWait(req.SessionID, req.Tool, req.Call, time.Now())
	if wait == nil {
		writeJSON(w, aiwire.PermissionAnswer{})
		return
	}
	defer o.Hub.leavePermissionWait(wait)
	tick := time.NewTicker(permissionCheckEvery)
	defer tick.Stop()
	for {
		select {
		case answer := <-wait.done:
			writeJSON(w, answer)
			return
		case now := <-tick.C:
			if !o.Hub.permissionWaitHolds(wait, now) {
				o.Hub.leavePermissionWait(wait)
				// 確かめている間に利用者が答えていれば、その答えを返す
				select {
				case answer := <-wait.done:
					writeJSON(w, answer)
				default:
					writeJSON(w, aiwire.PermissionAnswer{})
				}
				return
			}
		case <-r.Context().Done():
			return
		}
	}
}

// permissionAsk は、窓に許可の問いの中身を返す（{"ok": true, "call"}。もう待っていなければ {"ok": false, "reason": "not-pending"}）
func (o Options) permissionAsk(w http.ResponseWriter, r *http.Request) {
	call, ok := o.Hub.permissionCall(r.PathValue("id"))
	if !ok {
		writeJSON(w, map[string]any{"ok": false, "reason": "not-pending"})
		return
	}
	writeJSON(w, map[string]any{"ok": true, "call": call})
}

// answerPermission は、窓での答え {"id", "decision", "message"?} を受ける（もう待っていなければ {"ok": false, "reason": "not-pending"}）
func (o Options) answerPermission(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID string `json:"id"`
		aiwire.PermissionAnswer
	}
	if !readJSON(w, r, &req) {
		return
	}
	if req.ID == "" || (req.Decision != aiwire.PermissionAllow && req.Decision != aiwire.PermissionDeny) {
		http.Error(w, "the body must be {\"id\", \"decision\": \"allow\" or \"deny\", \"message\"?}", http.StatusBadRequest)
		return
	}
	ok, err := o.Hub.AnswerPermission(req.ID, req.PermissionAnswer, time.Now())
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if !ok {
		writeJSON(w, map[string]any{"ok": false, "reason": "not-pending"})
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

// waitsOf は、許可を求めているツールの覚え asking の、待っているフックの全部
func waitsOf(asking map[string][]*permissionWait) []*permissionWait {
	return slices.Concat(slices.Collect(maps.Values(asking))...)
}

// permissionAskedLocked は、参加者 p の AI のプログラムが、鍵 tool のツールの使用の許可を利用者に求めたことを覚え、停滞を解く（利用者を待っている。h.mu を持って呼ぶ）
func (h *Hub) permissionAskedLocked(p, tool string) {
	stalled, was := h.stalledLocked(p), h.askingPermissionLocked(p)
	st := h.stalls[p]
	asking := map[string][]*permissionWait{tool: nil}
	maps.Copy(asking, st.askingTools)
	st.askingTools = asking
	st.stalled = false
	h.setStallLocked(p, st)
	h.askingMovedLocked(p, stalled, was)
}

// askingPermissionLocked は、参加者 p の AI のプログラムが、ツールの使用の許可を利用者に求めていて、利用者がまだ答えていないか（h.mu を持って呼ぶ）
func (h *Hub) askingPermissionLocked(p string) bool {
	return len(h.stalls[p].askingTools) > 0
}

// permissionAnsweredLocked は、参加者 p が許可を求めている印を下ろし、全部下りたら窓に知らせる（h.mu を持って呼ぶ）: 鍵 tool のツールを使い終えた・
// その許可の問いに利用者が答えたならそのツールの印を、tool が空なら（ターンが終わった・どの問いに答えたかを部品が知らない）全部を。
// 断られてツールを使わずにターンが終わることもある
func (h *Hub) permissionAnsweredLocked(p, tool string) {
	st, ok := h.stalls[p]
	if !ok || len(st.askingTools) == 0 {
		return
	}
	asking, ended := map[string][]*permissionWait{}, waitsOf(st.askingTools)
	if tool != "" {
		asking = maps.Clone(st.askingTools)
		delete(asking, tool)
		ended = st.askingTools[tool]
	}
	endWaitsLocked(ended)
	st.askingTools = asking
	h.stalls[p] = st
	if len(ended) > 0 {
		h.permissionAsksChangedLocked()
	}
	if len(asking) == 0 {
		h.announceLive(p)
	}
}
