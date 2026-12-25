package server

import (
	"net/http"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// compactedText は、会話のコンパクトのあと、参加を伝える文をもう一度渡すときの頭（参加を伝える文が続く。carriedText より長くしない: joinedTextHeld がその長さで上限に収める）
const compactedText = "Your conversation was compacted. matomezu gives you again what it gave you when you joined (nothing to join again):"

// CompactedText は、会話のセッション session の会話がコンパクトされたあと、その会話に渡し直す英語の文（compactedText と参加を伝える文。
// 結んだ参加者が無いか、受け入れ済みでなければ空）。limit は AI のプログラムが名乗った、参加を伝える文の字数の上限（0 は上限なし）。
// 頼んだ会話のコンパクトも、AI のプログラムが自分でしたものも同じ（コンパクトで参加の決まりとノートが薄れるのを戻す）
func (h *Hub) CompactedText(session string, limit int) (string, error) {
	if session == "" {
		return "", nil
	}
	records, err := h.records()
	if err != nil {
		return "", err
	}
	rooms, err := h.workrooms()
	if err != nil {
		return "", err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	id := h.sessionParticipantHeld(records, session)
	for _, s := range records {
		if s.ID == id && s.accepted() {
			return compactedText + "\n" + h.joinedTextHeld(s, rooms, limit), nil
		}
	}
	return "", nil
}

// aiCompacted は、AI のプログラムの部品が、セッションの会話がコンパクトされたと知らせる（{"sessionId", "joinedMax", "phase"}。phase は、これから始まるなら aiwire.CompactStarting、済んだあとなら無い）。
// そのセッションに部品へ渡した会話のコンパクトの頼みがあれば、済んだあとの知らせで済んだと見て（RefreshCompacted）、会話に渡し直す文を返す（{"text"}。無ければ空）
func (o Options) aiCompacted(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SessionID string `json:"sessionId"`
		JoinedMax int    `json:"joinedMax"`
		Phase     string `json:"phase"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	if req.Phase != aiwire.CompactStarting {
		if err := o.Hub.RefreshCompacted(req.SessionID); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}
	text, err := o.Hub.CompactedText(req.SessionID, req.JoinedMax)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, struct {
		Text string `json:"text"`
	}{text})
}
