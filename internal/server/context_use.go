package server

// AI のコンテキストの量の知らせ: AI のフック（Claude Code の PostToolUse など）が、会話のセッションの今のコンテキストの量と、
// AI の側の物差し（自動で縮める所、無ければモデルの上限）を常駐に知らせる。そのセッション id が結ばれた参加者の記録に書いて置き場所に残し
// （常駐を起動し直しても、手の止まった AI の棒が消えない）、参加者の様子（participant-live と /api/data）に載せる。
// まだ誰にも結ばれていなければ、セッション id ごとにメモリで覚えておき、結ばれたときに参加者の記録へ移す（model.go と同じ）。
// 読めないと知らされたら消す（棒を出さない）。値が変わったときと、参加者にそのセッションが結ばれた・結び直されたときに窓に知らせ、同じ値なら知らせない。
// host が添えてあれば、先に、同じ AI のプログラムのプロセス id の参加者にそのセッション id を結び直す（model.go と同じ）。
//
//	POST /api/ai/context-use  {"sessionId", "host", "contextUse": {"used", "aiScale"} か "unknown", "afterTool"}  {} を返す。
//	afterTool は道具を使い終えたフック（PostToolUse）の知らせで、結ばれた参加者を呼ばれたとして数える（道具を使う AI は動いている。stall.go）

import (
	"encoding/json"
	"net/http"
	"time"
)

// contextUse は、会話のセッション 1 つの今のコンテキストの量（used）と AI の側の物差し（aiScale）。どちらもトークン
type contextUse struct {
	Used    int64 `json:"used"`
	AIScale int64 `json:"aiScale"`
}

// noContextUse は、量か物差しが分からない（知らされていない・読めないと知らされた）ときの値
var noContextUse = contextUse{}

// contextUnknown は、フックが量か物差しを読めなかったときに contextUse に書く値
const contextUnknown = "unknown"

// heardContext は、誰にも結ばれていないセッションについて、フックが知らせたコンテキストの量と、知らせた時点
type heardContext struct {
	use contextUse
	at  time.Time
}

const (
	// heardContextsMax は、覚えておく、誰にも結ばれていないセッションのコンテキストの量の数の上限（超えたら知らせた時点の古いものから捨てる）
	heardContextsMax = 256
	// heardContextKeep は、誰にも結ばれていないセッションのコンテキストの量を、知らされないまま覚えておく長さ
	heardContextKeep = 24 * time.Hour
)

// contextOfLocked は、セッション sessionID の今のコンテキストの量（誰にも結ばれていないうちに覚えた物か、結ばれた参加者の記録の物。
// 分からなければ noContextUse。h.mu を持って呼ぶ）
func (h *Hub) contextOfLocked(sessionID string) contextUse {
	if sessionID == "" {
		return noContextUse
	}
	if c, ok := h.heardContexts.get(sessionID); ok {
		return c.use
	}
	for _, n := range h.participantNotes {
		if n.SessionID == sessionID && n.ContextUse != noContextUse {
			return n.ContextUse
		}
	}
	return noContextUse
}

// calledByToolLocked は、道具を使い終えたフックが知らせた参加者 id（受け入れ済みで準備中でない物だけ）を、時点 now に呼ばれたとして数え、
// 停滞を知らせた覚えを消す（stall.go）。最後に呼ばれた時刻を窓に知らせ直したら true（h.mu を持って呼ぶ）。
// 道具を使う AI は動いているので、matomezu の道具を呼ばない作業の間も、生きていて停滞していないとする
func (h *Hub) calledByToolLocked(records []participantRecord, id string, now time.Time) bool {
	n := h.participantNotes[id]
	accepted := false
	for _, r := range records {
		if r.ID == id {
			accepted = r.accepted()
		}
	}
	if !accepted || !n.ready() {
		return false
	}
	announced := h.noteCalledLocked(id, now)
	h.stallMovedLocked(id, true)
	return announced
}

// HeardContextUse は、セッション sessionID の今のコンテキストの量が use（分からなければ noContextUse）だと、時点 now にフックが知らせたことを受ける。
// そのセッションが結ばれた参加者の記録を書き換え（値が変わったときだけ窓に知らせて置き場所に書く）、道具を使い終えた知らせ（afterTool）なら呼ばれたとして数え（calledByToolLocked）、
// 誰にも結ばれていなければ覚えておく。
// sessionID が空なら何もしない
func (h *Hub) HeardContextUse(sessionID string, p aiProgram, use contextUse, afterTool bool, now time.Time) error {
	if sessionID == "" {
		return nil
	}
	records, err := h.records()
	if err != nil {
		return err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	changed := h.rebindByHost(records, sessionID, p)
	changed = h.followHosts(records, sessionID, p) || changed
	bound := false
	for id, n := range h.participantNotes {
		if n.SessionID != sessionID {
			continue
		}
		bound = true
		if afterTool && h.calledByToolLocked(records, id, now) {
			changed = true
		}
		n = h.participantNotes[id]
		if n.ContextUse != use {
			n.ContextUse = use
			h.participantNotes[id] = n
			h.announceLive(id)
			changed = true
		}
	}
	if !bound {
		h.rememberContext(sessionID, use, now)
	}
	if !changed {
		return nil
	}
	return h.putParticipantNotes()
}

// rememberContext は、誰にも結ばれていないセッション sessionID のコンテキストの量を覚える（noContextUse なら忘れる）。
// 古くなったものを捨て、上限を超えたら知らせた時点の古いものから捨てる（h.mu を持って呼ぶ）
func (h *Hub) rememberContext(sessionID string, use contextUse, now time.Time) {
	if use == noContextUse {
		h.heardContexts.forget(sessionID)
		return
	}
	h.heardContexts.forgetIf(func(_ string, c heardContext) bool { return now.Sub(c.at) > heardContextKeep })
	h.heardContexts.keep(sessionID, heardContext{use: use, at: now}, heardContextsMax)
}

// readContextUse は、POST /api/ai/context-use の contextUse を読む（"unknown" か、量か物差しが正でない物は noContextUse。形に合わなければ ok が偽）
func readContextUse(raw json.RawMessage) (contextUse, bool) {
	var word string
	if json.Unmarshal(raw, &word) == nil {
		return noContextUse, word == contextUnknown
	}
	var use contextUse
	if json.Unmarshal(raw, &use) != nil {
		return noContextUse, false
	}
	if use.Used < 0 || use.AIScale <= 0 {
		return noContextUse, true
	}
	return use, true
}

// aiContextUse は、AI のフックが知らせたセッションのコンテキストの量を受ける（{"sessionId", "host", "hostSpace", "contextUse"}）
func (o Options) aiContextUse(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SessionID  string          `json:"sessionId"`
		Host       string          `json:"host"`
		HostSpace  string          `json:"hostSpace"` // host が通じるプロセス id の範囲の印
		ContextUse json.RawMessage `json:"contextUse"`
		AfterTool  bool            `json:"afterTool"` // 道具を使い終えたフックの知らせ（PostToolUse）
	}
	if !readJSON(w, r, &req) {
		return
	}
	p := aiProgram{req.Host, req.HostSpace}
	o.Hub.NoteLaterSession(req.SessionID, p)
	use, ok := readContextUse(req.ContextUse)
	if !ok {
		http.Error(w, "contextUse is neither {used, aiScale} nor \"unknown\"", http.StatusBadRequest)
		return
	}
	if err := o.Hub.HeardContextUse(req.SessionID, p, use, req.AfterTool, time.Now()); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{})
}
