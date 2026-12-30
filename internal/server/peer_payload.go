package server

// ほかのホストへ運ぶ matomezu ペイロード: アクションが hostId を書いて返した 1 通は、送ったバルクを書き終えたあとに、ホストごとのキューに入れて順に運ぶ
// （送ったバルクの答えは、運び終わるのを待たない）。運べなかったか、送り先の AI が受け取る前に相手が捨てたら、送り手のホストで、その 1 通の届かなかった結果の先（undelivered）を行う。
// 書いていなければ常駐のログに残すだけ。matomezu は送り直さない（答えが無いときに同じ封筒をもう 1 回送るのは carryEnvelope）。
// 届かなかった結果の理由は、決めた物（undeliveredReasons）だけにする

import (
	"encoding/json"
	"fmt"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"io"
	"os"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// hostQueueMax は、1 つのホストへ運ぶのを待つ 1 通の数の上限（超えた 1 通は運ばずに unreachable にする）
const hostQueueMax = 100

// hostQueues は、ペアリングしたホストごとの、運ぶのを待つ 1 通のキュー（運ぶ者はホストごとに 1 つ）と、未配達のメッセージ（ホスト接続待ち）
type hostQueues struct {
	mu      sync.Mutex
	waiting map[string][]delivery // ホスト id → 運ぶのを待つ 1 通（入れた順）
	running map[string]bool       // ホスト id → 運ぶ者が動いているか
	held    map[string]*heldQueue // ホスト id → 未配達のメッセージ（held_message.go）
	// heldKept は、置き場所に書いた、未配達のメッセージ（ホスト接続待ち）の残す形（held_message.go）
	heldKept  json.RawMessage
	lent      map[string]lentAssets        // 封筒の id → 運んで答えを待つ間、受けるホストに配るアセット（peer_asset.go）
	receiving map[receivedID]*receivedOnce // ほかのホストから届き、行っている最中のレシーバー宛ての封筒（receiveOnce）
	taking    map[string]*sync.Mutex       // ホスト id → そのホストからの、添えた物のある封筒を 1 通ずつにする鍵（takingFrom）
	// 未配達のメッセージ（ホスト接続待ち）を送り直してみる最初の間と上限（0 なら heldRetryFirst・heldRetryMax）
	retryFirst, retryMax time.Duration
	log                  io.Writer // 未配達のメッセージの出来事を書く所（nil なら常駐のログ。テストが替える。held_message.go の heldLog）
}

// 断りの理由のうち、ほかのホストとのやり取りと AI 間メッセージで使う物（届かなかった結果の先へ渡す物は、このどれか）
const (
	reasonNotAccepted = "not-accepted" // 受けるホストの利用者が、そのホストのプラグインメッセージを許可していない
	reasonRefused     = "refused"
	reasonUnreachable = "unreachable"
	reasonNoAnswer    = "no-answer"
	reasonNoRecipient = "no-recipient"
	reasonRallyLimit  = "rally-limit"
	reasonHopLimit    = "hop-limit"
	reasonCancelled   = "cancelled" // 承認待ちのまま終わった
	reasonDropped     = "dropped"   // 送り先の AI が受け取る前に捨てた
	reasonNoWindow    = "no-window" // 受けるホストに、つながっている窓が無い

	// AI 間メッセージ（send_message）だけの理由
	reasonUnknownRecipient = "unknown-recipient" // その名前のワークルームに AI がいない
	reasonUnknownHost      = "unknown-host"      // その名前のペアリングしたホストが無い
	reasonProtocolMismatch = "protocol-mismatch" // 相手のホストが別の常駐間通信プロトコルを持つ
	reasonHostClosed       = "host-closed"       // このホストがほかのホストとつながない
)

// undeliveredReasons は、ほかのホストへ運ぶときの答えの理由 → 届かなかった結果の理由（無い物は refused）
var undeliveredReasons = map[string]string{
	reasonNotAccepted:      reasonNotAccepted,
	reasonRefused:          reasonRefused,
	reasonUnreachable:      reasonUnreachable,
	reasonNoAnswer:         reasonNoAnswer,
	reasonNoRecipient:      reasonNoRecipient,
	reasonUnknownRecipient: reasonNoRecipient,
	reasonRallyLimit:       reasonRallyLimit,
	reasonHopLimit:         reasonHopLimit,
	reasonUnknownHost:      reasonUnreachable,
	reasonProtocolMismatch: reasonUnreachable,
	reasonHostClosed:       reasonUnreachable,
	reasonNoWindow:         reasonNoWindow,
}

// undeliveredReason は、運ぶときの答えの理由 reason の、届かなかった結果の理由
func undeliveredReason(reason string) string {
	if r, ok := undeliveredReasons[reason]; ok {
		return r
	}
	return reasonRefused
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

// pairedFrom は、ペアリングしたホストが行ったレシーバーの run が返した物の送り手: そのホスト（id とホストエイリアス）と、受けた 1 通の送り手、
// そのホストの requests が as-user か、そのホストから届く AI ラリーの上限
type pairedFrom struct {
	hostID, label string
	sender        engine.PayloadSender
	asUser        bool
	limit         int
}

// id は、送り手のホスト id（ペアリングしたホストでなければ空）
func (f *pairedFrom) id() string {
	if f == nil {
		return ""
	}
	return f.hostID
}

// pairedFromHeld は、ペアリングしたホスト hostID が行ったレシーバーの run（鎖 sc）が返した物の送り手。レシーバーの run でないか、もうペアリングしていなければ断る（h.mu を持って呼ぶ）
func (h *Hub) pairedFromHeld(hostID string, sc sendChain) (*pairedFrom, *Performed) {
	e := h.entrance.Load()
	if sc.from == nil || e == nil {
		return nil, &Performed{OK: false, Reason: reasonRefused, Detail: "another host sends payloads only from a receiver"}
	}
	r, label, ok := e.peers.pairedRecord(hostID)
	if !ok {
		return nil, &Performed{OK: false, Reason: reasonRefused, Detail: "the host that sent the payload is not paired with this host any more"}
	}
	return &pairedFrom{hostID: hostID, label: label, sender: *sc.from, asUser: r.Requests == requestsAsUser, limit: rallyLimitOf(r)}, nil
}

// pairedAsUserHeld は、ペアリングしたホスト hostID からの頼みを、利用者の頼みとして受けるか（そのホストの requests。ペアリングしていなければ偽。h.mu を持って呼ぶ）
func (h *Hub) pairedAsUserHeld(hostID string) bool {
	e := h.entrance.Load()
	if e == nil {
		return false
	}
	r, _, ok := e.peers.pairedRecord(hostID)
	return ok && r.Requests == requestsAsUser
}

// hostIDByLabelHeld は、matomezu ペイロードの送り先に書いたホストエイリアス label の、ペアリングしたホストの id。引けなければ（ほかのホストとのやり取りを止めている・
// そのエイリアスのホストが無い）、届かなかった結果の先を書いていても、バルクを断る答えを返す（書き方の誤りなので。h.mu を持って呼ぶ）
func (h *Hub) hostIDByLabelHeld(label string) (string, *Performed) {
	e := h.entrance.Load()
	if e == nil {
		return "", &Performed{OK: false, Reason: reasonRefused, Detail: settingOff + ", so the payload to host " + label + " cannot be sent" + nothingChanged}
	}
	target, labels := e.peers.byLabel(label)
	if target == nil {
		return "", &Performed{OK: false, Reason: reasonRefused, Detail: unknownHostDetail(label, labels) + nothingChanged}
	}
	return target.HostID, nil
}

// toHostHeld は、ほかのホスト m.To.HostID のワークルームへ運ぶ 1 通（封筒の id は id）を作る。送り手は sender（AI なら参加者 from で、ワークルームの名前 fromRoom）、
// 運べなかったときに行う届かなかった結果の先は failed（無ければ nil）。今運べないと分かれば、その理由を返す（h.mu を持って呼ぶ）
func (h *Hub) toHostHeld(m engine.Payload, id string, sender engine.PayloadSender, from, fromRoom string, byPairedHost bool, failed *pendingReceive, now time.Time) (delivery, *Performed) {
	if byPairedHost {
		return delivery{}, &Performed{OK: false, Reason: reasonRefused, Detail: "a receiver run for a payload from another host sends payloads only within this host, so the payload to host " + m.To.HostID + " cannot be sent"}
	}
	e := h.entrance.Load()
	if e == nil {
		return delivery{}, &Performed{OK: false, Reason: reasonUnreachable, Detail: settingOff + ", so the payload to host " + m.To.HostID + " cannot be sent"}
	}
	_, label, ok := e.peers.pairedRecord(m.To.HostID)
	if !ok {
		return delivery{}, &Performed{OK: false, Reason: reasonRefused, Detail: "no paired host has the id " + m.To.HostID + ", so the payload to it cannot be sent"}
	}
	if m.To.Receiver == "" && !fitsName(m.To.Workroom) {
		return delivery{}, &Performed{OK: false, Reason: reasonNoRecipient, Detail: fmt.Sprintf("no workroom has a name longer than %d characters, so the payload to host %s cannot be sent", workroomNameMax, label)}
	}
	if m.To.Receiver == "" && !fitsMessageText(m.Text) {
		return delivery{}, &Performed{OK: false, Reason: reasonRefused, Detail: fmt.Sprintf("the text of the payload to the workroom %s on host %s has %d characters, more than the %d another host takes", m.To.Workroom, label, utf8.RuneCountInString(m.Text), aiwire.MessageTextMax)}
	}
	env := Envelope{
		ID:          id,
		From:        WorkroomAddress{Host: e.config.Identity.HostID, Workroom: fromRoom},
		To:          WorkroomAddress{Host: m.To.HostID, Workroom: m.To.Workroom},
		Text:        fullMarked(m.Text), // 文に埋めた印の id は、相手のホストの知っている id でないので完全な id のまま渡す
		SentAt:      storage.Stamp(now),
		Sender:      sender.Kind,
		Plugin:      m.Plugin,
		Undelivered: failed != nil,
	}
	if m.To.Receiver != "" {
		env.Receiver = &engine.ReceiverDestination{Receiver: m.To.Receiver, On: m.To.On}
		env.Args = m.Args
		env.Assets = m.Assets
		env.CarryFile = m.CarryFile
	} else {
		env.Reply = m.ReplyReceiver != nil
		if sender.Kind == "ai" {
			env.Rally = h.rallyCountSent(from, m.To.HostID, m.To.Workroom)
		}
	}
	if len(mustJSON(env)) > envelopeBodyMax {
		return delivery{}, &Performed{OK: false, Reason: reasonRefused, Detail: "the payload to host " + label + " is too large to send"}
	}
	return delivery{envelope: env, from: from, toHost: m.To.HostID, host: label, failed: failed, plugin: m.Plugin, reply: m.ReplyReceiver}, nil
}

// receiveFromHost は、ほかのホストから届いたレシーバー宛ての封筒 env を、そのペアリングしたホストをアクターにして行い、最初のレシーバーの答えを返す
// （その run が返したレシーバー宛ては、答えたあとに行う）。利用者がそのホストの receiverPayloads を受けるにしていなければ、留守受けレシーバー宛てのほかは
// not-accepted で断る。同じ id の封筒は 1 回だけ行う（receiveOnce。h.mu を持たずに呼ぶ）
func (h *Hub) receiveFromHost(e *hostEntrance, env Envelope) MessageSent {
	host := env.From.Host
	r, label, ok := e.peers.pairedRecord(host)
	if !ok {
		return MessageSent{Reason: reasonRefused, Detail: "this host is not paired with the host that sent the payload"}
	}
	if r.ReceiverPayloads != receiverPayloadsAccepted && !h.unattendedReceiver(env) {
		return MessageSent{Reason: reasonNotAccepted, Detail: "the user of the receiving host does not take payloads to plugins from host " + label}
	}
	return h.receiveOnce(host, env.ID, func() MessageSent {
		var taken *takenFiles
		if len(env.Assets) > 0 || env.CarryFile != "" {
			defer h.hostQueues.takingFrom(host)()
			t, drop, err := h.newTakenFiles()
			if err != nil {
				return MessageSent{Reason: reasonRefused, Detail: "the receiving host could not take what the payload names from host " + label + ": " + err.Error()}
			}
			defer drop()
			taken = t
		}
		if err := h.fetchEnvelopeAssets(e, host, env, taken); err != nil {
			return MessageSent{Reason: reasonRefused, Detail: "the receiving host could not take the images the payload names from host " + label + ": " + err.Error()}
		}
		if err := h.fetchEnvelopeCarryFile(e, host, env, taken); err != nil {
			return MessageSent{Reason: reasonRefused, Detail: "the receiving host could not take the carry file the payload names from host " + label + ": " + err.Error()}
		}
		spent := env.Spent
		from := engine.PayloadSender{Kind: env.Sender, Workroom: env.From.Workroom, HostID: host}
		r := pendingReceive{envelope: env.ID, to: *env.Receiver, args: env.Args, pairedHost: host, from: from, hops: env.Hops, spent: &spent, plugin: env.Plugin, taken: taken}
		done, more := h.receiveOne(r)
		go h.receiveAll(more)
		if !done.OK {
			// 断った答えは覚えない: 断りの元が直ったあとに同じ封筒が送り直されたら、行い直す
			h.mu.Lock()
			h.performed.forget(receiveKey("envelope", r))
			h.mu.Unlock()
			return MessageSent{Reason: done.Reason, Detail: done.Detail}
		}
		return MessageSent{OK: true}
	})
}

// unattendedReceiver は、封筒 env が、留守受けレシーバー（定義の unattended）宛てか（窓が無い間も、プラグインメッセージを受けない間も通す）
func (h *Hub) unattendedReceiver(env Envelope) bool {
	if env.Receiver == nil || env.InReplyTo != "" {
		return false
	}
	ids, err := h.engine.UnattendedReceivers()
	if err != nil {
		return false
	}
	return slices.Contains(ids, env.Receiver.Receiver)
}

// carryLaterHeld は、ほかのホストへ運ぶ 1 通 ds を、ホストごとのキューに入れる（キューが一杯なら、その 1 通は運ばずに届かなかった結果の先を行う）。
// リプライを受けるレシーバーを書いた物は、運ぶ前に、そのホストからリプライを待つ物として覚える（運べなければ忘れる。h.mu を持って呼ぶ）
func (h *Hub) carryLaterHeld(ds []delivery) {
	if len(ds) == 0 {
		return
	}
	for _, d := range ds {
		if d.reply != nil {
			h.keepReplyHeld(d.envelope.ID, replyWait{to: *d.reply, plugin: d.plugin, peer: d.toHost})
		}
		if d.failed != nil {
			// 前と同じ封筒の id で送り直した 1 通は、また届かなければ、届かなかった結果の先をもう一度行う
			h.performed.forget(receiveKey("undelivered", *d.failed))
		}
		if d.failed != nil && d.envelope.Receiver == nil {
			h.undeliveredWaits.keep(undeliveredWaitKey(d.toHost, d.envelope.ID), *d.failed, undeliveredWaitsMax)
		}
	}
	q := &h.hostQueues
	q.mu.Lock()
	defer q.mu.Unlock()
	if q.waiting == nil {
		q.waiting, q.running = map[string][]delivery{}, map[string]bool{}
	}
	for _, d := range ds {
		if len(q.waiting[d.toHost]) >= hostQueueMax {
			go h.notCarried(d, Performed{OK: false, Reason: reasonUnreachable, Detail: fmt.Sprintf("more than %d payloads wait to be carried to host %s", hostQueueMax, d.host)})
			continue
		}
		q.waiting[d.toHost] = append(q.waiting[d.toHost], d)
		if !q.running[d.toHost] {
			q.running[d.toHost] = true
			go h.carryQueue(d.toHost)
		}
	}
}

// carryQueue は、ホスト hostID のキューを、空になるまで前から 1 通ずつ運ぶ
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
		h.notCarried(d, Performed{OK: false, Reason: reasonUnreachable, Detail: settingOff})
		return
	}
	c, base, ok := h.peerTarget(e, d.toHost)
	if !ok {
		h.notCarried(d, Performed{OK: false, Reason: reasonUnreachable, Detail: "where host " + d.host + " listens is not known"})
		return
	}
	if len(d.envelope.Assets) > 0 || d.envelope.CarryFile != "" {
		c = carrying(c)
	}
	done := h.lendAssets(d)
	sent, _ := h.carryRecorded(e, c, d, base)
	done()
	if !sent.OK {
		h.notCarried(d, Performed{OK: false, Reason: undeliveredReason(sent.Reason), Detail: sent.Detail})
	}
}

// notCarriedText は、ほかのホストへの 1 通 d が届かなかった（理由 why）ことを、送り手の AI に知らせる文
func notCarriedText(d delivery, why Performed) string {
	to := "the workroom " + d.envelope.To.Workroom
	if d.envelope.Receiver != nil {
		to = "the receiver " + d.envelope.Receiver.Receiver
	}
	text := "the payload you sent to " + to + " on host " + d.host + " was not delivered (" + why.Reason
	if why.Detail != "" {
		text += ": " + why.Detail
	}
	return text + "); matomezu does not send it again"
}

// notCarried は、ほかのホストへの 1 通 d が届かなかった（理由 why）ので、リプライと承認を待つ覚えを忘れ、その届かなかった結果の先を行う。書いていなければ常駐のログに残し、送り手が AI ならその AI に常駐メッセージで知らせる（h.mu を持たずに呼ぶ）
func (h *Hub) notCarried(d delivery, why Performed) {
	h.mu.Lock()
	h.forgetSentHeld(d.toHost, d.envelope.ID)
	h.mu.Unlock()
	if d.failed == nil {
		fmt.Fprintln(os.Stderr, stamp(), "the payload", d.envelope.ID, "to host", d.host, "was not delivered:", why.Reason, why.Detail)
		if d.from != "" {
			// 送り手が AI なら、その AI に知らせる（このホストの中の送り先なら、断りが返るのと同じに、届かなかった事を知れるように）
			h.mu.Lock()
			h.enqueueWake(wakeItem{participant: d.from, kind: wakeHost, line: hostLine(notCarriedText(d, why))})
			h.mu.Unlock()
		}
		return
	}
	r := *d.failed
	r.failed = &why
	_, more := h.receiveOne(r)
	h.receiveAll(more)
}

// replyToHost は、ほかのホスト hostID のアクションがリプライを待つ 1 通 req.ReplyTo へ、ワークルーム room の AI がリプライ（引数 req.Args）を封筒で送り返し、
// そのホストでリプライを受けたレシーバーの答えを返す（h.mu を持たずに呼ぶ）
func (h *Hub) replyToHost(hostID, room string, req MessageRequest) MessageSent {
	e := h.entrance.Load()
	if e == nil {
		return MessageSent{Reason: reasonHostClosed, Detail: settingOff + "; the reply was not sent"}
	}
	_, label, ok := e.peers.pairedRecord(hostID)
	if !ok {
		return MessageSent{Reason: reasonUnknownHost, Detail: "the host that waits for the reply is not paired with this host any more; the reply was not sent"}
	}
	c, base, ok := h.peerTarget(e, hostID)
	if !ok {
		return MessageSent{Reason: reasonUnreachable, Detail: "where host " + label + " listens is not known yet; the reply was not sent"}
	}
	env := Envelope{
		ID:        newEnvelopeID(),
		From:      WorkroomAddress{Host: e.config.Identity.HostID, Workroom: room},
		To:        WorkroomAddress{Host: hostID},
		SentAt:    storage.Stamp(time.Now()),
		Sender:    "ai",
		Args:      req.Args,
		InReplyTo: req.ReplyTo,
	}
	if len(mustJSON(env)) > envelopeBodyMax {
		return MessageSent{Reason: reasonRefused, Detail: "the reply is too large to send to host " + label}
	}
	sent, _ := h.carryEnvelope(e, c, hostID, label, base, env)
	sent.Screen = "" // 画面の URL は、断りの文（Detail）にも書いてある
	if sent.Reason == reasonNoAnswer {
		sent.Detail += ", so do not send it again before you hear from that host"
	}
	return sent
}

// receiveReply は、ほかのホストの AI が、こちらのアクションがリプライを待つ 1 通へ送り返したリプライの封筒 env を、リプライを受けるレシーバーで行い、その答えを返す。
// こちらがそのホストからリプライを待つ 1 通にだけ受ける（そのホストの receiverPayloads に関わらない）。レシーバーが断ったら、もう一度返せるように覚えを戻す。
// 同じ封筒が二度届いたら、前の答えを返す（h.mu を持たずに呼ぶ）
func (h *Hub) receiveReply(env Envelope) MessageSent {
	host := env.From.Host
	r := pendingReceive{envelope: env.ID, args: env.Args, pairedHost: host, inReplyTo: env.InReplyTo,
		from: engine.PayloadSender{Kind: "ai", Workroom: env.From.Workroom, HostID: host}}
	h.mu.Lock()
	if done, ok := h.performed.get(receiveKey("envelope", r)); ok {
		h.mu.Unlock()
		return replySent(done)
	}
	w, ok := h.replies.get(env.InReplyTo)
	if !ok || w.peer != host || w.recipient != "" {
		h.mu.Unlock()
		return MessageSent{Reason: "no-reply-wait", Detail: "no message from this host waits for a reply with that replyTo (a message takes one reply)"}
	}
	h.replies.forget(env.InReplyTo)
	h.undeliveredWaits.forget(undeliveredWaitKey(host, env.InReplyTo)) // リプライが来たので、承認待ちのまま終わる事はもう無い
	h.mu.Unlock()
	r.to, r.plugin = w.to, w.plugin
	done, more := h.receiveOne(r)
	go h.receiveAll(more)
	if !done.OK {
		h.mu.Lock()
		h.keepReplyHeld(env.InReplyTo, w)
		h.mu.Unlock()
	}
	return replySent(done)
}

// replySent は、リプライを受けたレシーバーの答え done を、リプライを送った AI への答えにする
func replySent(done Performed) MessageSent {
	if !done.OK {
		return MessageSent{Reason: done.Reason, Detail: done.Detail}
	}
	return MessageSent{OK: true, Result: done.Result}
}

// 承認を待つかもしれない 1 通: ほかのホストのワークルームへ運んだ、届かなかった結果の先を書いた 1 通は、送り先のホストで承認待ちのまま終わったら
// （キャンセル・上限で捨てる・送り先の参加者が抜ける）理由 cancelled で、送り先の AI が受け取る前に捨てたら理由 dropped で、届かなかった結果の先を行う（どちらもキャンセルの知らせの封筒で届く）。
// 何を行うかは、こちらが覚えた物だけから決める（封筒の値は使わない）。覚えは置き場所に残し（起動し直しても残る。resident_kept.go）、undeliveredWaitsMax 件を超えたら古い物から忘れる

// undeliveredWaitsMax は、承認を待つかもしれない 1 通を覚えておく数
const undeliveredWaitsMax = 1000

// undeliveredWaitKey は、ホスト hostID へ運んだ封筒 id の、承認を待つかもしれない 1 通の覚えの鍵（undeliveredWaitHost で、ホスト id を取り出せる）
func undeliveredWaitKey(hostID, id string) string { return hostID + "\x00" + id }

// undeliveredWaitHost は、覚えの鍵 k のホスト id
func undeliveredWaitHost(k string) string { host, _, _ := strings.Cut(k, "\x00"); return host }

// forgetSentHeld は、ホスト hostID へ送った封筒 id の、リプライ・届かなかった結果の先・捨てた知らせのための覚えを忘れる（h.mu を持って呼ぶ）
func (h *Hub) forgetSentHeld(hostID, id string) {
	if w, ok := h.replies.get(id); ok && w.peer == hostID {
		h.replies.forget(id)
	}
	h.undeliveredWaits.forget(undeliveredWaitKey(hostID, id))
	h.sentAway.forget(sentAwayKey(hostID, id))
}

// notApproved は、承認待ちのまま終わった 1 通の、届かなかった結果
var notApproved = Performed{OK: false, Reason: reasonCancelled, Detail: "the payload waited for the approval of the user of the receiving host, and was not approved"}

// runUndeliveredHeld は、このホストのアクションが返した 1 通 r の、届かなかった結果の先を、理由 why で行う（行うのは常駐の鍵を放したところで。h.mu を持って呼ぶ）
func (h *Hub) runUndeliveredHeld(r pendingReceive, why Performed) {
	h.replies.forget(r.envelope)
	r.failed = &why
	go func() {
		_, more := h.receiveOne(r)
		h.receiveAll(more)
	}()
}

// receiveNotApproved は、ほかのホストから届いた、承認待ちのまま終わったか、受け取られる前に捨てた（env.Dropped）ことを知らせる封筒 env を受ける:
// 覚えた 1 通なら、その届かなかった結果の先を行って真を返す。同じ封筒が二度届いても 1 度だけで、二度目も真。
// 覚えていなければ、捨てた知らせは送った控えがあるときだけ送り手の AI に知らせて真、承認待ちのまま終わった知らせは、送り手が利用者なら真（何もしない）、
// AI なら偽（キャンセルの知らせとして、その AI に知らせる）（h.mu を持たずに呼ぶ）
func (h *Hub) receiveNotApproved(env Envelope) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, seen := h.seenEnvelopes.get(env.ID); seen {
		return true
	}
	r, ok := h.undeliveredWaits.get(undeliveredWaitKey(env.From.Host, env.Cancel))
	if !ok && env.Dropped != "" {
		h.markSeenHeld(env.ID)
		h.tellSentDroppedHeld(env.From.Host, droppedNotice{ID: env.Cancel, Why: env.Dropped})
		return true
	}
	if !ok {
		return env.To.Workroom == ""
	}
	h.markSeenHeld(env.ID)
	h.forgetSentHeld(env.From.Host, env.Cancel)
	why := notApproved
	if env.Dropped != "" {
		why = droppedUndelivered(env.Dropped)
	}
	h.runUndeliveredHeld(r, why)
	return true
}

// receivedOnce は、ほかのホストから届いたレシーバー宛ての封筒 1 通を行った答え（行い終えるまで done は閉じない）
type receivedOnce struct {
	done chan struct{}
	sent MessageSent
}

// receiveOnce は、ほかのホスト host から届いたレシーバー宛ての封筒 id を 1 回だけ行う（do）。行っている最中なら、その答えを待って返し、行って受けた id なら、行わずに受けたと答える。
// 運ぶ側が答えを待ちきれずに同じ封筒を送り直しても、利用者があとで送り直しても、レコードを二度作らない。受けた id は常駐を起動し直しても残す（received。resident_kept.go）。
// 受けなかった id は覚えない（あとで送り直されたら行う。h.mu を持たずに呼ぶ）
func (h *Hub) receiveOnce(host, id string, do func() MessageSent) MessageSent {
	key := receivedID{Host: host, ID: id}
	q := &h.hostQueues
	h.mu.Lock()
	if _, ok := h.received.get(key.key()); ok {
		h.mu.Unlock()
		return MessageSent{OK: true}
	}
	q.mu.Lock()
	r, running := q.receiving[key]
	if !running {
		if q.receiving == nil {
			q.receiving = map[receivedID]*receivedOnce{}
		}
		r = &receivedOnce{done: make(chan struct{})}
		q.receiving[key] = r
	}
	q.mu.Unlock()
	h.mu.Unlock()
	if running {
		<-r.done
		return r.sent
	}
	r.sent = do()
	h.mu.Lock()
	if r.sent.OK {
		h.keepReceivedHeld(key)
	}
	q.mu.Lock()
	delete(q.receiving, key)
	q.mu.Unlock()
	h.mu.Unlock()
	close(r.done)
	return r.sent
}
