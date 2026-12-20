package server

// 未配達のメッセージ: ほかのホストへ運んで、届いておらず、あとで通り得る失敗（つなげない・答えが無い・受けるホストに窓が無い）だった
// send_message の AI 間メッセージとキャンセルの知らせ（承認待ちのまま終わった知らせと、届かなかった結果の先を書いた 1 通を捨てた知らせも）を、送ったホストの常駐がホストごとに持ち、
// そのホストとつながったら（noteConnected）同じ封筒（同じ id）を送った順に送り直す。受けたホストは同じ id を 1 通にする（deliver）。
// 持っている間にそのホストへ送る物は、直に運ばずに後ろに並べる（追い越さない）。持っている間は、間を伸ばしながら送り直してみる
// （リバース接続を張らない相手が黙って戻ったときのため）。matomezu ペイロードは持たない（届かなかった結果の先を行う。peer_payload.go）。
// 上限・期限（heldMessageTTL）・送り直して断られた・ペアリングを解いた・ほかのホストとつながない設定にした、のどれかで捨て、
// 送り手の AI がまだ参加者なら知らせる（キャンセルの知らせは常駐のログだけ）。利用者も画面で捨てられる（コントロールセンターの「ほかのホスト」）。
// 常駐だけが持つ記録で、置き場所に残す（起動し直しても残り、起動したら送り直してみる。期限は持ち始めた時刻から数える）。変わったら窓に知らせる（PeerLive.HeldMessages。キャンセルの知らせは見せない）。
// 常駐のログには、ホストごとに、届かない理由が変わったとき・持っていた物が届き終わったとき・捨てたときだけ書く（同じ理由の送り直しは書かない。本文は書かない）

import (
	"fmt"
	"io"
	"maps"
	"os"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

const (
	heldMessagesMax = 100            // 1 つのホストへの、未配達のメッセージの数の上限（超えた 1 通は持たずに断る）
	heldMessageTTL  = 24 * time.Hour // 未配達のメッセージを持つ間（過ぎたら捨てて知らせる）
)

// 持っている間に送り直してみる間の既定（倍にしていき、上限で止める。つながったと分かったら最初に戻す。hostQueues.retryFirst・retryMax で替えられる）
const (
	heldRetryFirst = 2 * time.Second
	heldRetryMax   = 60 * time.Second
)

// heldQueue は、1 つのホストへの、未配達のメッセージ（q.mu で守る）。送り直している最中の先頭は resendHeldMessages の物で、
// 捨てるときは取り除かずに drop を付け、送り直しから戻ったときに、届いていなければ捨てる
type heldQueue struct {
	items   []heldMessage
	sending bool          // 送り直している最中（送り直すのはホストごとに 1 つ）
	timer   *time.Timer   // 次に送り直してみる時
	wait    time.Duration // 次の間
	drop    *heldDrop     // 送り直している最中の先頭を、戻ったら捨てる理由
	label   string        // そのホストのホストエイリアス（常駐のログに書く）
	reason  string        // 最後に届かなかった理由（常駐のログに書いた物。空なら、まだ運んでいない）
	screen  string        // 最後に窓が無いので断られたときの、そのホストの画面の URL（無ければ空）
	since   time.Time     // 持ち始めた時刻（いまの物を持ってから。届き終わったら消える）
	carried int           // 送り直して届いた数
}

// heldDrop は、未配達のメッセージを捨てる理由
type heldDrop struct{ reason, detail string }

// settingOff は、利用者が「ほかのホストとつなぐ」を切にしているので運べないと AI に言う文
const settingOff = "this host does not connect to other hosts now (the user's setting is off)"

// notOpen は、入口が開いていないので運べないと AI に言う文（h.mu を持たずに呼ぶ）。利用者の設定が入なら、開く途中か開けなかったと言い、訳を見る所を添える
func (h *Hub) notOpen() string {
	settings, _ := h.Data()
	if s, err := h.engine.HostSettingsOf(settings); err == nil && s.Connect {
		return "this host's entrance for other hosts is not open now, though the user's setting is on (it is starting, or it could not open); the user can see why in the network settings of the control center"
	}
	return settingOff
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
		return MessageSent{Reason: reasonHostClosed, Detail: h.notOpen()}
	}
	if sent, added := h.addHeldMessage(d, now, MessageSent{}); added {
		return sent
	}
	c, base, ok := h.peerTarget(e, d.toHost)
	if !ok {
		sent, _ := h.addHeldMessage(d, now, MessageSent{Reason: reasonNoRoute})
		return sent
	}
	sent, later := h.carryEnvelope(e, c, d.toHost, d.host, base, d.envelope)
	if later {
		sent, _ = h.addHeldMessage(d, now, sent)
		return sent
	}
	if sent.OK {
		h.carried(d)
	}
	return sent
}

// addHeldMessage は、1 通 d を未配達のメッセージとして後ろに並べ、送り手への答えを返す。上限を超えたら持たずに断る。
// failed は、いま運んで届かなかった答え（Reason と Screen を見る）。Reason が空なら運んでおらず、そのホストに持っている物があるときだけ並べる（added は、並べたか断ったか）
func (h *Hub) addHeldMessage(d delivery, now time.Time, failed MessageSent) (sent MessageSent, added bool) {
	q := &h.hostQueues
	q.mu.Lock()
	hq := q.held[d.toHost]
	if failed.Reason == "" && (hq == nil || len(hq.items) == 0) {
		q.mu.Unlock()
		return MessageSent{}, false
	}
	if q.held == nil {
		q.held = map[string]*heldQueue{}
	}
	if hq == nil {
		hq = &heldQueue{wait: q.retry(true)}
		q.held[d.toHost] = hq
	}
	if hq.since.IsZero() {
		hq.since = now
	}
	hq.label = d.host
	behind := failed.Reason == ""
	line := noteHeldReasonLocked(d.toHost, hq, failed)
	if len(hq.items) >= heldMessagesMax {
		q.mu.Unlock()
		h.heldLog(line)
		return MessageSent{Reason: reasonUnreachable, Detail: fmt.Sprintf("host %s cannot be reached now, and more than %d messages to it wait to be sent again; the message was not sent", d.host, heldMessagesMax)}, true
	}
	hq.items = append(hq.items, heldMessage{d: d, heldAt: now})
	h.saveHeldMessagesLocked()
	if !hq.sending && hq.timer == nil {
		h.scheduleResendLocked(d.toHost, hq)
	}
	detail := heldDetail(hq.label, hq.reason, hq.screen, behind)
	q.mu.Unlock()
	h.heldLog(line)
	if d.envelope.Cancel == "" {
		h.tellPeers()
	}
	return MessageSent{OK: true, Queued: true, Delivers: aiwire.DeliversHostReturns, Detail: detail}, true
}

// retry は、送り直してみる最初の間（first）か上限（q.mu を持って呼ぶ）
func (q *hostQueues) retry(first bool) time.Duration {
	switch {
	case first && q.retryFirst > 0:
		return q.retryFirst
	case first:
		return heldRetryFirst
	case q.retryMax > 0:
		return q.retryMax
	}
	return heldRetryMax
}

// scheduleResendLocked は、ホスト hostID へ、間 hq.wait を置いて送り直してみる（間は倍にしていく。q.mu を持って呼ぶ）
func (h *Hub) scheduleResendLocked(hostID string, hq *heldQueue) {
	hq.timer = time.AfterFunc(hq.wait, func() { h.resendHeldMessages(hostID, false) })
	hq.wait = min(hq.wait*2, h.hostQueues.retry(false))
}

// resendHeldMessages は、ホスト hostID への未配達のメッセージを、前から順に送り直す。また届かなければ、そこで止めて間を置く。
// 送り直して断られた物と、期限を過ぎた物は捨てて知らせる。back は、そのホストとつながったと分かったときか（間を最初に戻す。h.mu を持たずに呼ぶ）
func (h *Hub) resendHeldMessages(hostID string, back bool) {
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
		hq.wait = q.retry(true)
	}
	hq.sending = true
	q.mu.Unlock()
	for {
		q.mu.Lock()
		if len(hq.items) == 0 {
			hq.sending = false
			line := ""
			if q.held[hostID] == hq {
				delete(q.held, hostID)
				line = heldCarriedLine(hostID, hq, time.Now())
			}
			q.mu.Unlock()
			h.heldLog(line)
			return
		}
		m := hq.items[0]
		q.mu.Unlock()
		sent, later, expired := h.resendOne(m, time.Now())
		if !h.settleResent(hostID, hq, m, sent, later, expired) {
			return
		}
	}
}

// settleResent は、送り直した先頭 m の結果を片付ける: 届いたら承認待ちを外し、また届かずあとで通り得るなら（捨てる頼みが無ければ）間を置き、
// そのほかは取り除いて捨てる（理由は、捨てる頼み・期限 expired・断り）。続けて次を送り直すかを返す（q.mu を持たずに、hq.sending の間に呼ぶ）
func (h *Hub) settleResent(hostID string, hq *heldQueue, m heldMessage, sent MessageSent, later bool, expired string) bool {
	q := &h.hostQueues
	q.mu.Lock()
	drop := hq.drop
	hq.drop = nil
	if later && drop == nil {
		hq.sending = false
		h.scheduleResendLocked(hostID, hq)
		was := heldWhyOf(hq.reason, hq.screen)
		line := noteHeldReasonLocked(hostID, hq, sent)
		now := heldWhyOf(hq.reason, hq.screen)
		changed := (was == nil) != (now == nil) || (was != nil && *was != *now)
		q.mu.Unlock()
		h.heldLog(line)
		if changed {
			h.tellPeers()
		}
		return false
	}
	if sent.OK {
		hq.carried++
		hq.reason, hq.screen = "", "" // 届いたので、前の理由は今の理由でない（また届かなければ、もう一度ログに書く）
	}
	if len(hq.items) > 0 && hq.items[0].d.envelope.ID == m.d.envelope.ID {
		hq.items = hq.items[1:]
		h.saveHeldMessagesLocked()
	}
	more := q.held[hostID] == hq
	if !more {
		hq.sending = false
	}
	q.mu.Unlock()
	if m.d.envelope.Cancel == "" || sent.OK {
		h.tellPeers()
	}
	switch {
	case sent.OK:
		h.carried(m.d)
	case drop != nil:
		h.dropHeldMessage(m.d, drop.reason, drop.detail)
	case expired != "":
		h.dropHeldMessage(m.d, reasonUnreachable, expired)
	default:
		h.dropHeldMessage(m.d, sent.Reason, sent.Detail)
	}
	return more
}

// resendOne は、未配達のメッセージ m を 1 度送り直す。later は、また届かず、あとで通り得るか（このホストの入口が閉じている間も）。expired は、期限を過ぎて送らなかった理由
func (h *Hub) resendOne(m heldMessage, now time.Time) (sent MessageSent, later bool, expired string) {
	if now.Sub(m.heldAt) >= heldMessageTTL {
		return MessageSent{}, false, fmt.Sprintf("host %s could not be reached for %s", m.d.host, heldMessageTTL)
	}
	e := h.entrance.Load()
	if e == nil || !h.HostStatus().Open {
		return MessageSent{Reason: reasonHostClosed}, true, ""
	}
	c, base, ok := h.peerTarget(e, m.d.toHost)
	if !ok {
		return MessageSent{Reason: reasonNoRoute}, true, ""
	}
	sent, later = h.carryEnvelope(e, c, m.d.toHost, m.d.host, base, m.d.envelope)
	return sent, later, ""
}

// dropHeldMessage は、未配達のメッセージ d を捨てた（理由 reason・detail）ことを常駐のログに書き、送り手の AI がまだ参加者なら知らせる（キャンセルの知らせは知らせない。h.mu を持たずに呼ぶ）
func (h *Hub) dropHeldMessage(d delivery, reason, detail string) {
	what := "a message"
	if d.envelope.Cancel != "" {
		what = "the cancel of message " + d.envelope.Cancel
	}
	h.heldLog(fmt.Sprintf("dropped %s to host %s (%s): %s %s", what, d.host, shortID(d.toHost), reason, detail))
	if d.envelope.Cancel != "" || d.from == "" {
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

// reasonNoRoute は、ホストへ頼む先が無いので運ばなかった理由（常駐のログだけで使う。相手の待ち受けアドレスを知らず、相手が張った接続も無いか、LAN へ頼みに行かない間）
const reasonNoRoute = "no-route"

// heldLog は、未配達のメッセージの出来事 line を常駐のログに 1 行書く（空なら書かない。hostQueues.log があればそこへ。q.mu を持たずに呼ぶ）
func (h *Hub) heldLog(line string) {
	if line == "" {
		return
	}
	w := io.Writer(os.Stderr)
	if h.hostQueues.log != nil {
		w = h.hostQueues.log
	}
	fmt.Fprintln(w, stamp(), "held messages:", line)
}

// noteHeldReasonLocked は、ホスト hostID への持っている物が、答え failed（Reason と Screen）で届かなかったとき: 理由と画面の URL を hq に書き、前の理由と違えばログに書く 1 行を返す（同じなら空。q.mu を持って呼ぶ）
func noteHeldReasonLocked(hostID string, hq *heldQueue, failed MessageSent) string {
	reason := failed.Reason
	if reason == "" {
		return ""
	}
	hq.screen = failed.Screen
	if reason == hq.reason {
		return ""
	}
	was := hq.reason
	hq.reason = reason
	line := fmt.Sprintf("host %s (%s) did not take them: %s; they are sent again later", hq.label, shortID(hostID), reason)
	if was != "" {
		line += " (before: " + was + ")"
	}
	return line
}

// heldDetail は、ホスト label への 1 通を持ったときの、送り手の AI への答えの文: 届かない理由 reason（screen は、窓が無いときの、そのホストの画面の URL）。
// behind なら、先に持っている物の後ろに並べた（理由は、先の物が届かなかった理由）
func heldDetail(label, reason, screen string, behind bool) string {
	why := "host " + label + " cannot be reached now"
	switch reason {
	case reasonNoWindow:
		why = "the user of host " + label + " has no matomezu screen open now"
		if screen != "" {
			why += " (on that machine, the screen of the matomezu it runs is at " + screen + "; the user can open it there)"
		}
	case reasonNoAnswer:
		why = "host " + label + " did not answer"
	}
	if behind {
		cause := " (" + why + ")"
		if reason == "" {
			cause = "" // 起動し直したあとか、前の物が届いたあとで、まだ理由を知らない
		}
		return "earlier messages to host " + label + " wait to be sent again" + cause + "; this one waits behind them and is sent after them"
	}
	return why + "; this host keeps the message and sends it again when that host can take it"
}

// shortID は、ホスト id の頭 8 字（常駐のログで、ホストエイリアスの似たホストを見分ける）
func shortID(id string) string {
	return id[:min(8, len(id))]
}

// heldCarriedLine は、ホスト hostID への持っていた物を送り終えたとき、送り直して届いた物があれば、その数と持っていた間をログに書く 1 行（無ければ空。q.mu を持って呼ぶ）
func heldCarriedLine(hostID string, hq *heldQueue, now time.Time) string {
	if hq.carried == 0 {
		return ""
	}
	return fmt.Sprintf("host %s (%s) took %d held messages, held for %s", hq.label, shortID(hostID), hq.carried, now.Sub(hq.since).Round(time.Second))
}

// heldDroppedText は、未配達のメッセージ d を捨てた（理由 reason・detail）ことを、送り手の AI に知らせる文
func heldDroppedText(d delivery, reason, detail string) string {
	text := "the message you sent to the workroom " + d.envelope.To.Workroom + " on host " + d.host + " (" + quote(gistOf(d.envelope.Text)) + ") was not delivered (" + reason
	if detail != "" {
		text += ": " + detail
	}
	return text + "); matomezu does not send it again"
}

// dropHeldMessagesIf は、送り先のホストが drop に当たる、未配達のメッセージをみな捨てて知らせる（理由 detail。h.mu を持たずに呼ぶ）。
// 送り直している最中の先頭は、送り直しから戻ったときに、届いていなければ捨てる
func (h *Hub) dropHeldMessagesIf(drop func(hostID string) bool, detail string) {
	q := &h.hostQueues
	q.mu.Lock()
	var dropped []heldMessage
	for id, hq := range q.held {
		if !drop(id) {
			continue
		}
		if hq.timer != nil {
			hq.timer.Stop()
			hq.timer = nil
		}
		if hq.sending && len(hq.items) > 0 {
			hq.drop = &heldDrop{reason: reasonUnreachable, detail: detail}
			dropped = append(dropped, hq.items[1:]...)
			hq.items = hq.items[:1]
		} else {
			dropped = append(dropped, hq.items...)
			hq.items = nil
		}
		delete(q.held, id)
	}
	h.saveHeldMessagesLocked()
	q.mu.Unlock()
	if len(dropped) == 0 {
		return
	}
	h.tellPeers()
	for _, m := range dropped {
		h.dropHeldMessage(m.d, reasonUnreachable, detail)
	}
}

// HeldRow は、画面に出す未配達のメッセージ 1 通: 封筒の id・送り手と送り先のワークルーム・本文の頭・送った時刻
type HeldRow struct {
	ID     string `json:"id"`
	From   string `json:"from"`
	To     string `json:"to"`
	Gist   string `json:"gist"`
	SentAt string `json:"sentAt"`
}

// heldRows は、ホスト id → そのホストへの未配達のメッセージ（送った順。キャンセルの知らせと、捨てる頼みの付いた先頭は入れない）
func (h *Hub) heldRows() (map[string][]HeldRow, map[string]*HeldWhy) {
	q := &h.hostQueues
	q.mu.Lock()
	defer q.mu.Unlock()
	out, whys := map[string][]HeldRow{}, map[string]*HeldWhy{}
	for id, hq := range q.held {
		if w := heldWhyOf(hq.reason, hq.screen); w != nil {
			whys[id] = w
		}
		for i, m := range hq.items {
			if env := m.d.envelope; env.Cancel == "" && (i > 0 || hq.drop == nil) {
				out[id] = append(out[id], HeldRow{ID: env.ID, From: env.From.Workroom, To: env.To.Workroom, Gist: gistOf(env.Text), SentAt: env.SentAt})
			}
		}
	}
	return out, whys
}

// HeldWhy は、画面に出す、未配達のメッセージが最後に届かなかった理由: reason は no-window・unreachable・no-answer のどれか、
// screen は no-window のときの、そのホストの画面の URL（相手が答えなかったら無い）
type HeldWhy struct {
	Reason string `json:"reason"`
	Screen string `json:"screen,omitempty"`
}

// heldWhyOf は、届かなかった理由 reason（screen）の、画面に出す形（まだ運んでいなければ nil。つながらない理由は unreachable にまとめる）
func heldWhyOf(reason, screen string) *HeldWhy {
	switch reason {
	case "":
		return nil
	case reasonNoWindow:
		return &HeldWhy{Reason: reasonNoWindow, Screen: screen}
	case reasonNoAnswer:
		return &HeldWhy{Reason: reasonNoAnswer}
	}
	return &HeldWhy{Reason: reasonUnreachable}
}

// DropHeldMessage は、利用者が画面で、ホスト hostID への未配達のメッセージ id を捨てたとき: 捨てて、送り手の AI に知らせる。
// 送り直している最中の先頭は、送り直しから戻ったときに、届いていなければ捨てる（届いていれば知らせない）
func (h *Hub) DropHeldMessage(hostID, id string) {
	const reason, detail = "dropped", "the user of this host dropped it"
	q := &h.hostQueues
	q.mu.Lock()
	hq := q.held[hostID]
	var dropped *heldMessage
	if hq != nil {
		for i, m := range hq.items {
			if m.d.envelope.ID != id || m.d.envelope.Cancel != "" {
				continue
			}
			if i == 0 && hq.sending {
				hq.drop = &heldDrop{reason: reason, detail: detail}
			} else {
				dropped = &m
				hq.items = slices.Delete(hq.items, i, i+1)
			}
			break
		}
	}
	h.saveHeldMessagesLocked()
	q.mu.Unlock()
	h.tellPeers()
	if dropped != nil {
		h.dropHeldMessage(dropped.d, reason, detail)
	}
}

// heldMessagesRecord は、置き場所の常駐だけが持つ記録のうち、未配達のメッセージの名前
const heldMessagesRecord = "held-messages"

// keptHeldMessage は、置き場所に残す未配達のメッセージ 1 通（送り直すのに要る、封筒・送り手の参加者・送り先のホストとそのホストエイリアス・持ち始めた時刻）
type keptHeldMessage struct {
	ToHost   string    `json:"toHost"`
	Host     string    `json:"host,omitempty"`
	From     string    `json:"from,omitempty"`
	Envelope Envelope  `json:"envelope"`
	HeldAt   time.Time `json:"heldAt"`
}

// saveHeldMessagesLocked は、未配達のメッセージを、ホスト id の順・持った順に、前に書いた物と違えば置き場所に書く（q.mu を持って呼ぶ）
func (h *Hub) saveHeldMessagesLocked() {
	q := &h.hostQueues
	kept := []keptHeldMessage{}
	for _, id := range slices.Sorted(maps.Keys(q.held)) {
		for _, m := range q.held[id].items {
			kept = append(kept, keptHeldMessage{ToHost: m.d.toHost, Host: m.d.host, From: m.d.from, Envelope: m.d.envelope, HeldAt: m.heldAt})
		}
	}
	putResident(h.store, heldMessagesRecord, kept, &q.heldKept)
}

// loadHeldMessages は、置き場所に残した未配達のメッセージを読み込む（送り直してみる間は armHeldMessages が立てる）
// （ペアリングを解いたホストの物は、ホストどうしの入口を立てたときの片付けが捨てて知らせる。h を作るときに呼ぶ）
func (h *Hub) loadHeldMessages() error {
	var kept []keptHeldMessage
	body, err := loadResident(h.store, heldMessagesRecord, &kept)
	if err != nil || body == nil {
		return err
	}
	q := &h.hostQueues
	q.mu.Lock()
	defer q.mu.Unlock()
	q.held = map[string]*heldQueue{}
	for _, k := range kept {
		if k.ToHost == "" || k.Envelope.ID == "" {
			continue
		}
		hq := q.held[k.ToHost]
		if hq == nil {
			hq = &heldQueue{wait: q.retry(true), label: k.Host, since: k.HeldAt}
			q.held[k.ToHost] = hq
		}
		hq.items = append(hq.items, heldMessage{d: delivery{envelope: k.Envelope, from: k.From, host: k.Host, toHost: k.ToHost}, heldAt: k.HeldAt})
	}
	q.heldKept = body
	return nil
}

// armHeldMessages は、読み込んだ未配達のメッセージを、ホストごとに間を置いて送り直してみる（h を作り終えたところで呼ぶ）
func (h *Hub) armHeldMessages() {
	q := &h.hostQueues
	q.mu.Lock()
	defer q.mu.Unlock()
	for id, hq := range q.held {
		if !hq.sending && hq.timer == nil {
			h.scheduleResendLocked(id, hq)
		}
	}
}
