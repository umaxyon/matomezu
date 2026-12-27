package server

// ほかのホストとの AI 間メッセージ: 送り手の常駐が、ペアリングしたホストの Pinned の口 POST /peer/v1/message に封筒 1 通を同期で運ぶ。
// 送り手のホストは TLS で見た相手の鍵で決まり、封筒の From.Host と違えば断る（書き換えない）。送り先の参加者は受けたホストが引く。
// 届く行には、送り手のホストエイリアスを添え、そのホストの requests が as-user なら印を付ける。
// requests を ask-user に戻したら、キューに残っている印つきの行を承認待ちへ移し、ペアリングを解いたら、そのホストから届いた行を捨てる（followPeerLines）。
// つながらなかった・相手が受けなかったと答えた（確かに届いていない）ときは unreachable、常駐間通信プロトコルの版が合わないときは protocol-mismatch で断り、送ったのに答えが無ければ同じ封筒をもう 1 回送る（受けた側は同じ id を 1 通にする）。
// それにも答えが無ければ、届いたかもしれないので no-answer で返す
//
//	POST /peer/v1/message 封筒（Envelope）  {"ok": true, "queued": true}、または断った理由 {"ok": false, "reason", "detail"}（unknown-recipient）。形の合わない封筒は 400

import (
	"bytes"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/peer"
	"github.com/umaxyon/matomezu/internal/storage"
)

const (
	envelopeBodyMax = 64 << 10 // 届く封筒の本文の上限（バイト）
	workroomNameMax = 20       // ワークルームの名前の上限（字。base の WORKROOM_NAME_MAX と同じ。送る前と、届く封筒で確かめる）
)

// remoteMessageHead は、ほかのホストの AI からの知らせの頭（from は送り手のワークルーム名で、空なら送り手はそのホストの利用者。host は送り手のホストエイリアス、asUser は印を付けるか）
func remoteMessageHead(from, host string, asUser bool) string {
	head := "matomezu from AI " + quote(from) + " on host " + quote(host)
	if from == "" {
		head = "matomezu from the user on host " + quote(host)
	}
	if asUser {
		head += " " + aiwire.AsUserMark
	}
	return head + ":"
}

// sendToHost は、ワークルーム from の参加者から、ホストエイリアス req.Host のペアリングしたホストのワークルーム req.To へ封筒を運ぶ（h.mu を持たずに呼ぶ）
func (h *Hub) sendToHost(from, fromID string, req MessageRequest, now time.Time) MessageSent {
	e, target, refused := h.pairedByLabel(req.Host)
	if target == nil {
		return refused
	}
	if utf8.RuneCountInString(req.To) > workroomNameMax {
		return MessageSent{Reason: reasonUnknownRecipient, Detail: fmt.Sprintf("no workroom has a name longer than %d characters; the message was not sent", workroomNameMax)}
	}
	req.Text = fullMarked(req.Text) // 文に埋めた印の id は、相手のホストの知っている id でないので完全な id のまま渡す
	self := e.config.Identity.HostID
	h.mu.Lock()
	rally := h.rallyCountSent(fromID, target.HostID, req.To)
	h.mu.Unlock()
	d := delivery{
		envelope: Envelope{
			ID:     newEnvelopeID(),
			From:   WorkroomAddress{Host: self, Workroom: from},
			To:     WorkroomAddress{Host: target.HostID, Workroom: req.To},
			Text:   req.Text,
			SentAt: storage.Stamp(now),
			Rally:  rally,
			Sender: "ai",
		},
		from:   fromID,
		toHost: target.HostID,
		host:   req.Host,
	}
	return h.carryOrHold(e, d, now)
}

// carryRecorded は、1 通 d を carryEnvelope で運ぶ。AI が送り手なら、送り先のホストが捨てたかキャンセルしたと知らせてきたときのための控え（leavers.go）を、
// 運ぶ前に持つ（知らせは運んだ答えより先に届きうる）。届いていないと確かに言えれば忘れる（前に運んだときの控えは残す。h.mu を持たずに呼ぶ）
func (h *Hub) carryRecorded(e *hostEntrance, c *http.Client, d delivery, base string) (sent MessageSent, later bool) {
	key := sentAwayKey(d.toHost, d.envelope.ID)
	h.mu.Lock()
	_, before := h.sentAway.get(key)
	if !before {
		h.keepSentAwayHeld(d)
	}
	h.mu.Unlock()
	sent, later = h.carryEnvelope(e, c, d.toHost, d.host, base, d.envelope)
	if !before && !sent.OK && sent.Reason != reasonNoAnswer {
		h.mu.Lock()
		h.sentAway.forget(key)
		h.mu.Unlock()
	}
	return sent, later
}

// carryEnvelope は、ホスト hostID（ホストエイリアス label）の頼む先 base へ封筒 env を運び、答えを返す。答えが無ければ同じ封筒をもう 1 回送り、
// 届いていないと確かに言える失敗は unreachable・unknown-host・protocol-mismatch、2 回とも答えが無ければ no-answer。
// later は、届いておらず、あとで通り得る失敗か: つなげなかった・TLS を結べなかった・答えが無い・受けるホストに窓が無い（鍵の食い違いと、相手が断った物は入らない。h.mu を持たずに呼ぶ）
func (h *Hub) carryEnvelope(e *hostEntrance, c *http.Client, hostID, label, base string, env Envelope) (sent MessageSent, later bool) {
	body := mustJSON(env)
	var err error
	for try := 0; try < 2; try++ {
		sent, err = h.postEnvelope(e, c, hostID, base, body)
		if err == nil || notSent(err) {
			break
		}
	}
	switch {
	case err == nil:
		return sent, !sent.OK && sent.Reason == reasonNoWindow
	case errors.Is(err, peer.ErrNotPaired):
		return MessageSent{Reason: reasonUnknownHost, Detail: "host " + label + " is not paired with this host any more; the message was not sent"}, false
	case errors.As(err, new(peer.ProtocolMismatchError)):
		return h.protocolRefused(e, hostID, label, err), false
	case errors.As(err, new(answeredError)):
		return MessageSent{Reason: reasonUnreachable, Detail: "host " + label + " did not take the message (" + err.Error() + "); the message was not sent"}, false
	case notSent(err):
		return MessageSent{Reason: reasonUnreachable, Detail: "host " + label + " could not be reached; the message was not sent"}, mayPassLater(err)
	default:
		return MessageSent{Reason: reasonNoAnswer, Detail: "host " + label + " did not answer, twice; the message may have arrived"}, true
	}
}

// mayPassLater は、届いていない頼みの失敗 err（ペアリングしていない・版が合わない・相手が受けなかったと答えた、を除く）が、あとで通り得る物か:
// つなげなかった・TLS を結べなかった。鍵が合わない相手は、送り直しても通らない
func mayPassLater(err error) bool {
	return !errors.Is(err, peer.ErrKeyMismatch)
}

// answeredError は、相手が 200 でない答えで封筒を受けなかったこと（受けていないと相手が言った）
type answeredError struct{ status int }

func (e answeredError) Error() string { return fmt.Sprintf("it answered %d", e.status) }

// notSent は、頼みが相手に届いていないと確かに言える失敗か: つなげなかった・鍵が合わなかった・TLS を結べなかった・常駐間通信プロトコルの版が合わなかった・相手が受けなかったと答えた
func notSent(err error) bool {
	var op *net.OpError
	var rec tls.RecordHeaderError
	return errors.Is(err, peer.ErrNotPaired) || errors.Is(err, peer.ErrKeyMismatch) || errors.As(err, new(peer.ProtocolMismatchError)) || errors.As(err, new(answeredError)) ||
		(errors.As(err, &op) && op.Op == "dial") || errors.As(err, &rec) || handshakeFailed(err)
}

// handshakeFailed は、TLS を結ぶ所で失敗したか。net/http は、TLS を結ぶ途中の時間切れ・切断を型でなく文で返す
// （transport.go の "net/http: TLS handshake timeout" と、tls の "tls: ... handshake ..."）ので、文で見分ける
func handshakeFailed(err error) bool {
	return strings.Contains(err.Error(), "TLS handshake")
}

// protocolRefused は、ホスト hostID（ホストエイリアス label）と常駐間通信プロトコルの版が合わず送れなかったときの断り。様子にも書いて窓に知らせる（確かめたときと同じ）
func (h *Hub) protocolRefused(e *hostEntrance, hostID, label string, err error) MessageSent {
	var pm peer.ProtocolMismatchError
	errors.As(err, &pm)
	state := protocolState(pm)
	ps := e.peers
	ps.mu.Lock()
	if l := ps.live[hostID]; l != nil {
		l.State = state
		delete(ps.copies, hostID)
	}
	ps.mu.Unlock()
	h.tellPeers()
	which := "this host"
	if state == PeerUpdateThat {
		which = "host " + label
	}
	return MessageSent{Reason: reasonProtocolMismatch, Detail: "host " + label + "'s matomezu keeps another protocol; update " + which + " with matomezu update. The message was not sent"}
}

// postEnvelope は、ホスト hostID へ、頼む先 base（peerTarget）へ封筒 body を渡し、相手の答えを返す。相手が「ペアリングしていない」と答えたら、こちらも消す
func (h *Hub) postEnvelope(e *hostEntrance, c *http.Client, hostID, base string, body []byte) (MessageSent, error) {
	resp, err := c.Post(base+peer.MessagePath, "application/json", bytes.NewReader(body))
	if errors.Is(err, peer.ErrNotPaired) {
		h.dropPairedHost(e.peers, hostID, "because it answered that it is not paired")
	}
	if err != nil {
		return MessageSent{}, err
	}
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 16<<10))
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return MessageSent{}, answeredError{resp.StatusCode}
	}
	var sent MessageSent
	if err := json.Unmarshal(b, &sent); err != nil {
		return MessageSent{}, fmt.Errorf("the answer could not be read: %w", err)
	}
	out := MessageSent{OK: sent.OK, Queued: sent.Queued, Reason: sent.Reason, Detail: sent.Detail, Screen: sent.Screen}
	if out.OK {
		out.Delivers = aiwire.KnownDelivers(sent.Delivers) // 古い版の相手は、いつ渡るかを答えない
		if sent.AwaitsUser {
			out.Delivers = aiwire.DeliversUserApproval
		}
		out.Alive = aliveOf(sent.Alive) // 古い版の相手は、生きているかを答えない
	}
	return out, nil
}

// peerMessage は、ペアリングしたホストから封筒 1 通を受ける口
func (h *Hub) peerMessage(w http.ResponseWriter, r *http.Request) {
	fromHost, _ := peer.RequestHost(r)
	var env Envelope
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, envelopeBodyMax)).Decode(&env); err != nil {
		http.Error(w, "bad envelope", http.StatusBadRequest)
		return
	}
	self := h.selfHostID()
	if !fitsEnvelopeID(env.ID) || env.From.Host != fromHost || self == "" || env.To.Host != self || !fitsSender(env) || !fitsBody(env) {
		http.Error(w, "bad envelope", http.StatusBadRequest)
		return
	}
	writeJSON(w, h.receiveEnvelope(env))
}

// fitsBody は、封筒の中身が形に合うか: レシーバー宛てはレシーバーと送ったプラグインがあり、本文もワークルームも無く、段数と数が上限まで（peer_payload.go）。
// ほかは送り先のワークルームがあり、AI 間メッセージは本文があり、キャンセルの知らせの本文は、取り消した本文の頭（gistMax 字と … まで。pending_message.go）
func fitsBody(env Envelope) bool {
	if env.InReplyTo != "" {
		return fitsEnvelopeID(env.InReplyTo) && env.Receiver == nil && env.Sender != "user" && env.To.Workroom == "" && env.Text == "" && env.Cancel == "" && env.Plugin == "" && env.Hops == 0 && env.Spent == 0
	}
	if env.Receiver != nil {
		return env.Receiver.Receiver != "" && len(env.Receiver.Receiver) <= envelopeIDMax && len(env.Receiver.On) <= envelopeIDMax && env.Plugin != "" && len(env.Plugin) <= envelopeIDMax &&
			env.To.Workroom == "" && env.Text == "" && env.Cancel == "" && env.InReplyTo == "" &&
			env.Hops >= 0 && env.Hops <= hopLimit && env.Spent >= 0 && env.Spent <= receivesMax && fitsAssets(env.Assets) &&
			(env.CarryFile == "" || assetIDPattern.MatchString(env.CarryFile))
	}
	if len(env.Assets) > 0 || env.CarryFile != "" {
		return false
	}
	// 届かなかった結果の先を行う送り手へのキャンセルの知らせは、送り手が利用者ならワークルームが無い
	if !(fitsName(env.To.Workroom) || (env.Cancel != "" && env.Undelivered && env.To.Workroom == "")) || len(env.Args) > 0 || env.Hops != 0 || env.Spent != 0 {
		return false
	}
	if env.Dropped != "" && (env.Cancel == "" || !env.Undelivered || dropReason(env.Dropped) == "") {
		return false
	}
	if env.Cancel != "" {
		return utf8.RuneCountInString(env.Text) <= gistMax+1 && fitsEnvelopeID(env.Cancel)
	}
	return env.Text != "" && fitsMessageText(env.Text)
}

// fitsMessageText は、ほかのホストへ運ぶワークルーム宛ての文 text が、本文の上限（aiwire.MessageTextMax）までか
func fitsMessageText(text string) bool { return utf8.RuneCountInString(text) <= aiwire.MessageTextMax }

// fitsSender は、封筒の送り手が形に合うか: AI（ai）ならそのワークルームの名前があり、利用者（user。matomezu ペイロードだけ）なら無い
func fitsSender(env Envelope) bool {
	switch env.Sender {
	case "ai":
		return fitsName(env.From.Workroom)
	case "user":
		return env.From.Workroom == "" && env.Cancel == ""
	}
	return false
}

// envelopeIDMax は、ほかのホストから届く封筒の id と、封筒に書くレシーバーなどの id の長さの上限（バイト。newEnvelopeID の作る id より十分長い）
const envelopeIDMax = 128

// envelopeIDPattern は、ほかのホストから届く封筒の id の形（newEnvelopeID の作る id はこれに合う）
var envelopeIDPattern = regexp.MustCompile(`^[0-9A-Za-z-]+$`)

// fitsEnvelopeID は、ほかのホストから届いた封筒の id が形に合うか
func fitsEnvelopeID(id string) bool {
	return len(id) <= envelopeIDMax && envelopeIDPattern.MatchString(id)
}

func fitsName(s string) bool { return s != "" && utf8.RuneCountInString(s) <= workroomNameMax }

// noWindowDetail は、窓が無いので封筒を断った理由の文（screen は、受けたホストの画面の URL。無ければ空）
func noWindowDetail(screen string) string {
	at := ""
	if screen != "" {
		at = " (its screen is at " + screen + " on that machine)"
	}
	return "the user of the receiving host has no matomezu screen open now" + at + ", so it did not arrive (it may be sent again after the screen is open)"
}

// receiveEnvelope は、ほかのホストから届いた封筒 env を、送り先のワークルームの参加者のキューに入れる（同じ id は 1 通にする）
func (h *Hub) receiveEnvelope(env Envelope) MessageSent {
	e := h.entrance.Load()
	if e == nil {
		return MessageSent{Reason: reasonUnknownRecipient, Detail: "this host does not connect to other hosts now"}
	}
	// 窓が無い間は、キャンセルの知らせ（承認待ちのまま終わった知らせと、届かなかった結果の先を書いた 1 通を捨てた知らせも）と、留守受けレシーバー宛てのほかは断る（送ったホストは持って、窓が開いたら送り直す）。
	// リプライを断っても待っている封筒の記録は残すので、窓が開いたあとに返し直せる
	if env.Cancel == "" && !h.unattendedReceiver(env) && h.noWindow(time.Now()) {
		h.mu.Lock()
		first := !h.refusedNoWindow
		h.refusedNoWindow = true
		h.mu.Unlock()
		if first {
			label, _, _ := e.peers.labelOf(env.From.Host)
			h.heldLog(fmt.Sprintf("refused a message from host %s (%s): no window is open; it is sent again after a window opens (this is written once until then)", label, shortID(env.From.Host)))
		}
		screen := ""
		if u := h.screenURL.Load(); u != nil {
			screen = *u
		}
		return MessageSent{Reason: reasonNoWindow, Detail: noWindowDetail(screen), Screen: screen}
	}
	if env.Receiver != nil {
		return h.receiveFromHost(e, env)
	}
	if env.InReplyTo != "" {
		return h.receiveReply(env)
	}
	if env.Cancel != "" && env.Undelivered && h.receiveNotApproved(env) {
		return MessageSent{OK: true, Queued: true}
	}
	label, asUser, limit := e.peers.labelOf(env.From.Host)
	if env.Cancel != "" {
		// AI ラリーにも承認待ちにも数えず、送った 1 通の控えにある送り手に知らせるだけ
		h.mu.Lock()
		h.receiveCancelHeld(env, label)
		h.mu.Unlock()
		return MessageSent{OK: true, Queued: true}
	}
	records, err := h.records()
	if err != nil {
		return MessageSent{Reason: reasonUnknownRecipient, Detail: err.Error()}
	}
	rooms, err := h.workrooms()
	if err != nil {
		return MessageSent{Reason: reasonUnknownRecipient, Detail: err.Error()}
	}
	// 送り手がそのホストの利用者なら、AI ラリーに数えない
	open, found, queued := h.receiveHeld(records, rooms, delivery{envelope: env, host: label, peer: env.From.Host, asUser: asUser, limit: limit, unrallied: env.Sender == "user"})
	if found {
		if !queued.OK {
			return rallyRefusal(env.To.Workroom, limit)
		}
		return queued
	}
	// 断りの句は、常駐の鍵を放してから自分の一覧を読んで作る（一覧は ps.mu の下）
	return MessageSent{Reason: reasonUnknownRecipient, Detail: "no AI is in a workroom named " + env.To.Workroom + "; " +
		h.sendableClause(open, "list_workrooms with host and offset", "no AI is in a workroom now")}
}

// receiveHeld は、h.mu を持って、封筒 d.envelope を送り先のワークルームの AI に届ける（found。受けた答えが queued。AI ラリーの上限を超えて届けなければ queued.OK が偽）。
// いなければ、AI のいるワークルームの名前 open
func (h *Hub) receiveHeld(records []participantRecord, rooms []workroomRecord, d delivery) (open []string, found bool, queued MessageSent) {
	h.mu.Lock()
	defer h.mu.Unlock()
	occupant := h.occupants(records)
	for _, room := range rooms {
		if occupant[room.ID] == "" {
			continue
		}
		open = append(open, room.Name)
		if room.Name == d.envelope.To.Workroom {
			d.to = occupant[room.ID]
			if !h.deliver(d) {
				return nil, true, MessageSent{}
			}
			queued = h.queuedFor(d.to)
			if needsApproval(d) {
				queued.Delivers, queued.AwaitsUser = aiwire.DeliversUnknown, true
			}
			return nil, true, queued
		}
	}
	return open, false, MessageSent{}
}

// followPeerLines は、キューに残っている、ほかのホストから届いた行を、ペアリングしたホストの今の様子に合わせる: ペアリングを解いたホスト（known に無い）から届いた物は
// 捨て（リプライの送り先をもう引けない。そのホストから届いた承認待ちも消す）、もう as-user でないホスト（asUser に無い）から届いた、まだ渡していない物は、印を外して承認待ちへ移す（putWakesLocked。利用者が承認した 1 通は残す）。
// 起こす知らせの通り道に貸している行は、渡せずに戻ったら移す（h.mu を持って呼ぶ）
func (h *Hub) followPeerLines(known, asUser map[string]bool) {
	// ペアリングを解いたホストとの間の、リプライと承認を待つ 1 通と受けた封筒も忘れ、そのホストから届いた承認待ちも知らせずに消す（receiver.go・peer_payload.go・pending_message.go）
	h.replies.forgetIf(func(_ string, w replyWait) bool { return w.peer != "" && !known[w.peer] })
	h.undeliveredWaits.forgetIf(func(k string, _ pendingReceive) bool { return !known[undeliveredWaitHost(k)] })
	h.sentAway.forgetIf(func(k string, _ sentAway) bool { return !known[sentAwayHost(k)] })
	h.received.forgetIf(func(_ string, r receivedID) bool { return !known[r.Host] })
	if len(h.pending) > 0 && len(h.takePendingHeld(func(p pendingMessage) bool { return !known[p.SenderHost] })) > 0 {
		h.pendingChangedHeld()
	}
	for id, q := range h.wakeQueue {
		kept := q[:0]
		for _, it := range q {
			if it.kind == wakeMessage && it.peer != "" {
				if !known[it.peer] {
					continue
				}
				if it.unapproved != nil {
					it.asUser = asUser[it.peer]
				}
			}
			kept = append(kept, it)
		}
		h.putWakesLocked(id, kept)
	}
}

// labelsLocked は、ペアリングしたホストのホストエイリアス（ホスト id → ホストエイリアス）: 今の利用者名とホスト名（つながったときに聞いた組。無ければレコードが持つ最後に聞いた組）に、
// ホスト id の頭をいつも添える（4 字から、組んだ名前の同じホストの間でどれも違うまで伸ばす。例 alice@desk 7F3A）。届く行・send_message の host・画面の詳しい所に、同じホストエイリアスを使う（ps.mu を持って呼ぶ）
func (ps *peerState) labelsLocked() map[string]string {
	return withKeyHeads(ps.namesLocked(aliasName), true)
}

// userLabelsLocked は、参加者リストのほかのホストの行に出す名前（ホスト id → 名前）: 今の利用者名（無ければホスト名）。同じ名前の行が 2 つ以上あるときだけ、
// ホスト id の頭を添える（例 alice・alice 7F3A）。画面だけの名前で、AI には見せない（ps.mu を持って呼ぶ）
func (ps *peerState) userLabelsLocked() map[string]string {
	return withKeyHeads(ps.namesLocked(func(name, userName string) string {
		if userName != "" {
			return userName
		}
		return name
	}), false)
}

// namesLocked は、ペアリングしたホストごとに、今のホスト名と利用者名の組（つながって聞いた組。無ければレコードが持つ最後に聞いた組）から compose で組んだ名前（ps.mu を持って呼ぶ）
func (ps *peerState) namesLocked(compose func(name, userName string) string) map[string]string {
	names := map[string]string{}
	for id, r := range ps.known {
		name, userName := r.Name, r.UserName
		if l := ps.live[id]; l != nil && l.Name != "" {
			name, userName = l.Name, l.UserName
		}
		names[id] = compose(name, userName)
	}
	return names
}

// aliasName は、ホストエイリアスの、ホスト id の頭の前: 利用者名@ホスト名（利用者名を名乗らない相手はホスト名だけ）
func aliasName(name, userName string) string {
	if userName == "" {
		return name
	}
	return userName + "@" + name
}

// hostLabel は、ペアリングの前のホスト（見つけた・頼んでいる・頼まれた）に出す名前: ホストエイリアスと同じ形で、ホスト id の頭は 4 字（ペアリングしたホストとの重なりは見ない）。
// ホスト名 name かホスト id hostID が分からなければ空
func hostLabel(name, userName, hostID string) string {
	if name == "" || hostID == "" {
		return ""
	}
	return withKeyHeads(map[string]string{hostID: aliasName(name, userName)}, true)[hostID]
}

// withKeyHeads は、ホスト id → 名前 names に、空白とホスト id の頭を添える（always なら全部に、でなければ同じ名前が 2 つ以上の物だけ）。頭は 4 字から、同じ名前の間でどれも違うまで伸ばす
func withKeyHeads(names map[string]string, always bool) map[string]string {
	same := map[string][]string{} // 名前 → その名前のホスト id
	for id, name := range names {
		same[name] = append(same[name], id)
	}
	out := make(map[string]string, len(names))
	for name, ids := range same {
		if !always && len(ids) < 2 {
			out[ids[0]] = name
			continue
		}
		n := keyHeadLen(ids)
		for _, id := range ids {
			out[id] = name + " " + strings.ToUpper(id[:n])
		}
	}
	return out
}

// keyHeadLen は、ホスト id の並び ids の頭を、どれも違うまで伸ばした長さ（4 字から）
func keyHeadLen(ids []string) int {
	for n := 4; ; n++ {
		seen := map[string]bool{}
		unique := true
		for _, id := range ids {
			if n >= len(id) {
				return len(id)
			}
			if seen[id[:n]] {
				unique = false
				break
			}
			seen[id[:n]] = true
		}
		if unique {
			return n
		}
	}
}

// byLabel は、ホストエイリアス label のペアリングしたホスト（無ければ nil）と、全部のホストエイリアス（並べた物）
func (ps *peerState) byLabel(label string) (*pairedHostRecord, []string) {
	ps.mu.Lock()
	defer ps.mu.Unlock()
	var found *pairedHostRecord
	all := []string{}
	for id, l := range ps.labelsLocked() {
		all = append(all, l)
		if l == label {
			r := ps.known[id]
			found = &r
		}
	}
	slices.Sort(all)
	return found, all
}

// labelOf は、ペアリングしたホスト hostID のホストエイリアスと、requests が as-user かと、そのホストから届く AI ラリーの上限
func (ps *peerState) labelOf(hostID string) (label string, asUser bool, rallyLimit int) {
	ps.mu.Lock()
	defer ps.mu.Unlock()
	r := ps.known[hostID]
	return ps.labelsLocked()[hostID], r.Requests == requestsAsUser, rallyLimitOf(r)
}

// pairedAndAsUser は、ペアリングしたホストの id と、そのうち requests が as-user の物
func (ps *peerState) pairedAndAsUser() (known, asUser map[string]bool) {
	ps.mu.Lock()
	defer ps.mu.Unlock()
	known, asUser = map[string]bool{}, map[string]bool{}
	for id, r := range ps.known {
		known[id] = true
		if r.Requests == requestsAsUser {
			asUser[id] = true
		}
	}
	return known, asUser
}
