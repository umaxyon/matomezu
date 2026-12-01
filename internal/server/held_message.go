package server

// 未配達のメッセージ: ほかのホストへ運んで、届いておらず、あとで通り得る失敗（つなげない・答えが無い・受けるホストに窓が無い）だった
// send_message の AI 間メッセージとキャンセルの知らせ（承認待ちのまま終わった知らせも）を、送ったホストの常駐がホストごとに持ち、
// そのホストとつながったら（noteConnected）同じ封筒（同じ id）を送った順に送り直す。受けたホストは同じ id を 1 通にする（deliver）。
// 持っている間にそのホストへ送る物は、直に運ばずに後ろに並べる（追い越さない）。持っている間は、間を伸ばしながら送り直してみる
// （リバース接続を張らない相手が黙って戻ったときのため）。matomezu ペイロードは持たない（届かなかった結果の先を行う。peer_payload.go）。
// 上限・期限（heldMessageTTL）・送り直して断られた・ペアリングを解いた・ほかのホストとつながない設定にした、のどれかで捨て、
// 送り手の AI がまだ参加者なら知らせる（キャンセルの知らせは常駐のログだけ）。利用者も画面で捨てられる（コントロールセンターの「ほかのホスト」）。
// 常駐だけが持つ記録で、起動し直すと消える。変わったら窓に知らせる（PeerLive.Undelivered。キャンセルの知らせは見せない）

import (
	"fmt"
	"os"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

const (
	heldMessagesMax = 100            // 1 つのホストへの、未配達のメッセージの数の上限（超えた 1 通は持たずに断る）
	heldMessageTTL  = 24 * time.Hour // 未配達のメッセージを持つ間（過ぎたら捨てて知らせる）
)

// 持っている間に送り直してみる間（倍にしていき、上限で止める。つながったと分かったら最初に戻す）
var (
	heldRetryFirst = 2 * time.Second
	heldRetryMax   = 60 * time.Second
)

// heldQueue は、1 つのホストへの、未配達のメッセージ（q.mu で守る）
type heldQueue struct {
	items   []heldMessage
	sending bool          // 送り直している最中（送り直すのはホストごとに 1 つ）
	timer   *time.Timer   // 次に送り直してみる時
	wait    time.Duration // 次の間
}

// heldMessage は、未配達のメッセージ 1 通と、持ち始めた時刻
type heldMessage struct {
	d      delivery
	heldAt time.Time
}

// carryOrHold は、ほかのホストへの 1 通 d（send_message の AI 間メッセージかキャンセルの知らせ）を運び、答えを返す。
// 届かず、あとで通り得るなら、未配達のメッセージとして持つ。そのホストに持っている物があれば、運ばずに後ろに並べる（h.mu を持たずに呼ぶ）
func (h *Hub) carryOrHold(e *hostEntrance, d delivery, now time.Time) MessageSent {
	if !h.HostStatus().Open {
		return MessageSent{Reason: "host-closed", Detail: "this host does not connect to other hosts now (the user's setting is off)"}
	}
	if h.holdsFor(d.toHost) {
		return h.holdMessage(d, now)
	}
	c, base, ok := h.peerTarget(e, d.toHost)
	if !ok {
		return h.holdMessage(d, now)
	}
	sent, later := h.carryEnvelope(e, c, d.toHost, d.host, base, d.envelope)
	if later {
		return h.holdMessage(d, now)
	}
	if sent.OK {
		h.carried(d)
	}
	return sent
}

// holdsFor は、ホスト hostID への未配達のメッセージがあるか
func (h *Hub) holdsFor(hostID string) bool {
	q := &h.hostQueues
	q.mu.Lock()
	defer q.mu.Unlock()
	return q.held[hostID] != nil && len(q.held[hostID].items) > 0
}

// holdMessage は、1 通 d を未配達のメッセージとして後ろに並べ、送り手への答えを返す。上限を超えたら持たずに断る
func (h *Hub) holdMessage(d delivery, now time.Time) MessageSent {
	sent := h.holdLocked(d, now)
	if sent.OK {
		h.tellPeers()
	}
	return sent
}

// holdLocked は、holdMessage の中身（q.mu を取って放す）
func (h *Hub) holdLocked(d delivery, now time.Time) MessageSent {
	q := &h.hostQueues
	q.mu.Lock()
	defer q.mu.Unlock()
	if q.held == nil {
		q.held = map[string]*heldQueue{}
	}
	hq := q.held[d.toHost]
	if hq == nil {
		hq = &heldQueue{wait: heldRetryFirst}
		q.held[d.toHost] = hq
	}
	if len(hq.items) >= heldMessagesMax {
		return MessageSent{Reason: "unreachable", Detail: fmt.Sprintf("host %s cannot be reached now, and more than %d messages to it wait to be sent again; the message was not sent", d.host, heldMessagesMax)}
	}
	hq.items = append(hq.items, heldMessage{d: d, heldAt: now})
	if !hq.sending && hq.timer == nil {
		h.scheduleResendLocked(d.toHost, hq)
	}
	return MessageSent{OK: true, Queued: true, Delivers: aiwire.DeliversHostReturns}
}

// scheduleResendLocked は、ホスト hostID へ、間 hq.wait を置いて送り直してみる（間は倍にしていく。q.mu を持って呼ぶ）
func (h *Hub) scheduleResendLocked(hostID string, hq *heldQueue) {
	hq.timer = time.AfterFunc(hq.wait, func() { h.resendHeld(hostID, false) })
	hq.wait = min(hq.wait*2, heldRetryMax)
}

// resendHeld は、ホスト hostID への未配達のメッセージを、前から順に送り直す。また届かなければ、そこで止めて間を置く。
// 送り直して断られた物と、期限を過ぎた物は捨てて知らせる。back は、そのホストとつながったと分かったときか（間を最初に戻す。h.mu を持たずに呼ぶ）
func (h *Hub) resendHeld(hostID string, back bool) {
	q := &h.hostQueues
	q.mu.Lock()
	hq := q.held[hostID]
	if hq == nil || hq.sending {
		q.mu.Unlock()
		return
	}
	if hq.timer != nil {
		hq.timer.Stop()
		hq.timer = nil
	}
	if back {
		hq.wait = heldRetryFirst
	}
	hq.sending = true
	q.mu.Unlock()
	for {
		q.mu.Lock()
		if len(hq.items) == 0 {
			if q.held[hostID] == hq {
				delete(q.held, hostID)
			}
			q.mu.Unlock()
			return
		}
		m := hq.items[0]
		q.mu.Unlock()
		sent, later, gone := h.resendOne(m, time.Now())
		q.mu.Lock()
		if later {
			hq.sending = false
			if q.held[hostID] == hq {
				h.scheduleResendLocked(hostID, hq)
			}
			q.mu.Unlock()
			return
		}
		if len(hq.items) > 0 && hq.items[0].d.envelope.ID == m.d.envelope.ID {
			hq.items = hq.items[1:]
		}
		q.mu.Unlock()
		h.tellPeers()
		switch {
		case gone != "":
			h.dropHeld(m.d, "unreachable", gone)
		case sent.OK:
			h.carried(m.d)
		default:
			h.dropHeld(m.d, sent.Reason, sent.Detail)
		}
	}
}

// resendOne は、未配達のメッセージ m を 1 度送り直す。later は、また届かず、あとで通り得るか。gone は、送らずに捨てる理由（期限を過ぎた・つながない設定）
func (h *Hub) resendOne(m heldMessage, now time.Time) (sent MessageSent, later bool, gone string) {
	if now.Sub(m.heldAt) >= heldMessageTTL {
		return MessageSent{}, false, fmt.Sprintf("host %s could not be reached for %s", m.d.host, heldMessageTTL)
	}
	e := h.entrance.Load()
	if e == nil || !h.HostStatus().Open {
		return MessageSent{}, false, "this host does not connect to other hosts now (the user's setting is off)"
	}
	c, base, ok := h.peerTarget(e, m.d.toHost)
	if !ok {
		return MessageSent{}, true, ""
	}
	sent, later = h.carryEnvelope(e, c, m.d.toHost, m.d.host, base, m.d.envelope)
	return sent, later, ""
}

// dropHeld は、未配達のメッセージ d を捨てた（理由 reason・detail）ことを、送り手の AI がまだ参加者なら知らせる。キャンセルの知らせは常駐のログに残すだけ（h.mu を持たずに呼ぶ）
func (h *Hub) dropHeld(d delivery, reason, detail string) {
	if d.envelope.Cancel != "" || d.from == "" {
		fmt.Fprintln(os.Stderr, stamp(), "the cancel of message", d.envelope.Cancel, "to host", d.host, "was dropped:", reason, detail)
		return
	}
	records, err := h.records()
	if err != nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, id := range h.occupants(records) {
		if id == d.from {
			h.enqueueWake(wakeItem{participant: d.from, kind: wakeHost, line: hostLine(heldDroppedText(d, reason, detail))})
			return
		}
	}
}

// heldDroppedText は、送り直しを待っていたメッセージ d を捨てた（理由 reason・detail）ことを、送り手の AI に知らせる文
func heldDroppedText(d delivery, reason, detail string) string {
	text := "the message you sent to the workroom " + d.envelope.To.Workroom + " on host " + d.host + " (" + quote(gistOf(d.envelope.Text)) + ") was not delivered (" + reason
	if detail != "" {
		text += ": " + detail
	}
	return text + "); matomezu does not send it again"
}

// dropHeldIf は、送り先のホストが drop に当たる、未配達のメッセージをみな捨てて知らせる（理由 detail。h.mu を持たずに呼ぶ）
func (h *Hub) dropHeldIf(drop func(hostID string) bool, detail string) {
	q := &h.hostQueues
	q.mu.Lock()
	var dropped []heldMessage
	for id, hq := range q.held {
		if !drop(id) {
			continue
		}
		if hq.timer != nil {
			hq.timer.Stop()
		}
		dropped = append(dropped, hq.items...)
		hq.items = nil
		delete(q.held, id)
	}
	q.mu.Unlock()
	if len(dropped) == 0 {
		return
	}
	h.tellPeers()
	for _, m := range dropped {
		h.dropHeld(m.d, "unreachable", detail)
	}
}

// UndeliveredRow は、画面に出す未配達のメッセージ 1 通: 封筒の id・送り手と送り先のワークルーム・本文の頭・送った時刻
type UndeliveredRow struct {
	ID     string `json:"id"`
	From   string `json:"from"`
	To     string `json:"to"`
	Gist   string `json:"gist"`
	SentAt string `json:"sentAt"`
}

// undeliveredRows は、ホスト id → そのホストへの未配達のメッセージ（送った順。キャンセルの知らせは入れない）
func (h *Hub) undeliveredRows() map[string][]UndeliveredRow {
	q := &h.hostQueues
	q.mu.Lock()
	defer q.mu.Unlock()
	out := map[string][]UndeliveredRow{}
	for id, hq := range q.held {
		for _, m := range hq.items {
			if env := m.d.envelope; env.Cancel == "" {
				out[id] = append(out[id], UndeliveredRow{ID: env.ID, From: env.From.Workroom, To: env.To.Workroom, Gist: gistOf(env.Text), SentAt: env.SentAt})
			}
		}
	}
	return out
}

// DropUndelivered は、利用者が画面で、ホスト hostID への未配達のメッセージ id を捨てたとき: 捨てて、送り手の AI に知らせる（送り直している最中の物は捨てない）
func (h *Hub) DropUndelivered(hostID, id string) {
	q := &h.hostQueues
	q.mu.Lock()
	hq := q.held[hostID]
	var dropped *heldMessage
	if hq != nil {
		for i, m := range hq.items {
			if m.d.envelope.ID == id && m.d.envelope.Cancel == "" && (i > 0 || !hq.sending) {
				dropped = &m
				hq.items = slices.Delete(hq.items, i, i+1)
				break
			}
		}
	}
	q.mu.Unlock()
	if dropped == nil {
		return
	}
	h.tellPeers()
	h.dropHeld(dropped.d, "dropped", "the user of this host dropped it")
}
