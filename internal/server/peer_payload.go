package server

// ほかのホストへ運ぶ matomezu ペイロード: アクションが hostId を書いて返した 1 通は、送ったバルクを書き終えたあとに、ホストごとの行列に入れて順に運ぶ
// （送ったバルクの答えは、運び終わるのを待たない）。運べなかったら、送り手のホストで、その 1 通の届かなかった結果の先（undelivered）を行う。
// 書いていなければ常駐のログに残すだけ。matomezu は送り直さない（答えが無いときに同じ封筒をもう 1 回送るのは carryEnvelope）。
// 届かなかった結果の理由は、決めた物（undeliveredReasons）だけにする

import (
	"fmt"
	"os"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// hostQueueMax は、1 つのホストへ運ぶのを待つ 1 通の数の上限（超えた 1 通は運ばずに unreachable にする）
const hostQueueMax = 100

// hostQueues は、ペアリングしたホストごとの、運ぶのを待つ 1 通の行列（運ぶ者はホストごとに 1 つ）
type hostQueues struct {
	mu      sync.Mutex
	waiting map[string][]delivery // ホスト id → 運ぶのを待つ 1 通（入れた順）
	running map[string]bool       // ホスト id → 運ぶ者が動いているか
}

// undeliveredReasons は、ほかのホストへの 1 通が届かなかったときに、届かなかった結果の先へ渡す理由。運ぶときの答えの理由を、この表で決めた物にする（無い物は refused）
var undeliveredReasons = map[string]string{
	"not-accepted":      "not-accepted",
	"refused":           "refused",
	"unreachable":       "unreachable",
	"no-answer":         "no-answer",
	"no-recipient":      "no-recipient",
	"unknown-recipient": "no-recipient",
	"rally-limit":       "rally-limit",
	"hop-limit":         "hop-limit",
	"unknown-host":      "unreachable",
	"protocol-mismatch": "unreachable",
	"host-closed":       "unreachable",
}

// undeliveredReason は、運ぶときの答えの理由 reason の、届かなかった結果の理由
func undeliveredReason(reason string) string {
	if r, ok := undeliveredReasons[reason]; ok {
		return r
	}
	return "refused"
}

// pairedRecord は、ペアリングしたホスト hostID のレコードとホストエイリアス（ペアリングしていなければ ok が偽）
func (ps *peerState) pairedRecord(hostID string) (r pairedHostRecord, label string, ok bool) {
	ps.mu.Lock()
	defer ps.mu.Unlock()
	r, ok = ps.known[hostID]
	if !ok {
		return pairedHostRecord{}, "", false
	}
	return r, ps.labelsLocked()[hostID], true
}

// toHostHeld は、ほかのホスト m.To.HostID のワークルームへ運ぶ 1 通（封筒の id は id）を作る。送り手は sender（AI なら参加者 from で、ワークルームの名前 fromRoom）、
// 運べなかったときに行う届かなかった結果の先は failed（無ければ nil）。今運べないと分かれば、その理由を返す（h.mu を持って呼ぶ）
func (h *Hub) toHostHeld(m engine.Payload, id string, sender engine.PayloadSender, from, fromRoom string, failed *pendingReceive, now time.Time) (delivery, *Performed) {
	e := h.entrance.Load()
	if e == nil {
		return delivery{}, &Performed{OK: false, Reason: "unreachable", Detail: "this host does not connect to other hosts now (the user's setting is off), so the payload to host " + m.To.HostID + " cannot be sent"}
	}
	_, label, ok := e.peers.pairedRecord(m.To.HostID)
	if !ok {
		return delivery{}, &Performed{OK: false, Reason: "refused", Detail: "no paired host has the id " + m.To.HostID + ", so the payload to it cannot be sent"}
	}
	if !fitsName(m.To.Workroom) {
		return delivery{}, &Performed{OK: false, Reason: "no-recipient", Detail: fmt.Sprintf("no workroom has a name longer than %d characters, so the payload to host %s cannot be sent", workroomNameMax, label)}
	}
	env := Envelope{
		ID:          id,
		From:        Address{Host: e.config.Identity.HostID, Workroom: fromRoom},
		To:          Address{Host: m.To.HostID, Workroom: m.To.Workroom},
		Text:        m.Text,
		SentAt:      storage.Stamp(now),
		Sender:      sender.Kind,
		Plugin:      m.Plugin,
		Undelivered: failed != nil,
	}
	if sender.Kind == "ai" {
		env.Rally = h.rallyCountSent(from, m.To.HostID, m.To.Workroom)
	}
	if len(mustJSON(env)) > envelopeBodyMax {
		return delivery{}, &Performed{OK: false, Reason: "refused", Detail: "the payload to host " + label + " is too large to send"}
	}
	return delivery{envelope: env, from: from, toHost: m.To.HostID, host: label, failed: failed, plugin: m.Plugin}, nil
}

// carryLater は、ほかのホストへ運ぶ 1 通 ds を、ホストごとの行列に入れる（行列が一杯なら、その 1 通は運ばずに届かなかった結果の先を行う）
func (h *Hub) carryLater(ds []delivery) {
	if len(ds) == 0 {
		return
	}
	q := &h.hostQueues
	q.mu.Lock()
	defer q.mu.Unlock()
	if q.waiting == nil {
		q.waiting, q.running = map[string][]delivery{}, map[string]bool{}
	}
	for _, d := range ds {
		if len(q.waiting[d.toHost]) >= hostQueueMax {
			go h.notCarried(d, Performed{OK: false, Reason: "unreachable", Detail: fmt.Sprintf("more than %d payloads wait to be carried to host %s", hostQueueMax, d.host)})
			continue
		}
		q.waiting[d.toHost] = append(q.waiting[d.toHost], d)
		if !q.running[d.toHost] {
			q.running[d.toHost] = true
			go h.carryQueue(d.toHost)
		}
	}
}

// carryQueue は、ホスト hostID の行列を、空になるまで前から 1 通ずつ運ぶ
func (h *Hub) carryQueue(hostID string) {
	q := &h.hostQueues
	for {
		q.mu.Lock()
		ds := q.waiting[hostID]
		if len(ds) == 0 {
			delete(q.waiting, hostID)
			delete(q.running, hostID)
			q.mu.Unlock()
			return
		}
		d := ds[0]
		q.waiting[hostID] = ds[1:]
		q.mu.Unlock()
		h.carryOne(d)
	}
}

// carryOne は、ほかのホストへの 1 通 d を運び、運べなければ届かなかった結果の先を行う（h.mu を持たずに呼ぶ）
func (h *Hub) carryOne(d delivery) {
	e := h.entrance.Load()
	if e == nil {
		h.notCarried(d, Performed{OK: false, Reason: "unreachable", Detail: "this host does not connect to other hosts now (the user's setting is off)"})
		return
	}
	c, base, ok := h.peerTarget(e, d.toHost)
	if !ok {
		h.notCarried(d, Performed{OK: false, Reason: "unreachable", Detail: "where host " + d.host + " listens is not known"})
		return
	}
	sent := h.carryEnvelope(e, c, d.toHost, d.host, base, d.envelope)
	if !sent.OK {
		h.notCarried(d, Performed{OK: false, Reason: undeliveredReason(sent.Reason), Detail: sent.Detail})
		return
	}
	if d.from != "" && d.envelope.To.Workroom != "" {
		// 受け手が、ほかのホストの送り手へ送れたので、その組の承認待ちは知らせずに消す（返事。pending_message.go）
		h.mu.Lock()
		h.dropRepliedHeld(func(p pendingMessage) bool {
			return p.Receiver == d.from && p.SenderHost == d.toHost && p.SenderRoom == d.envelope.To.Workroom
		})
		h.mu.Unlock()
	}
}

// notCarried は、ほかのホストへの 1 通 d が届かなかった（理由 why）ので、その届かなかった結果の先を行う。書いていなければ常駐のログに残す（h.mu を持たずに呼ぶ）
func (h *Hub) notCarried(d delivery, why Performed) {
	if d.failed == nil {
		fmt.Fprintln(os.Stderr, stamp(), "the payload", d.envelope.ID, "to host", d.host, "was not delivered:", why.Reason, why.Detail)
		return
	}
	r := *d.failed
	r.failed = &why
	_, more := h.receiveOne(r)
	h.receiveAll(more)
}
