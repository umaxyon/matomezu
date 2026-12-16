package server

// 承認待ち: ほかのホストから届いた AI 間メッセージのうち、利用者の頼みの印が付かない物を、届いた 1 通ごとに覚える。
// 同じホストの中の AI 間メッセージは承認待ちにしない（自由にやり取りさせる）。
// 承認待ちの間は、送り先の参加者のキューに入れず、届いた事も知らせない（承認の前に AI に読ませない）。送り先の参加者リストに吹き出しを出し、
// 利用者が承認すると、その 1 通を利用者の頼みの印を付けてキューに入れる（返事を待つ 1 通は、このときから返事を待つ）。キャンセルすると、送り手にだけ知らせる。
// 印の付く物として届いてキューで待つ間に、送り手のホストが as-user でなくなったら、まだ渡していない物は承認待ちに移す（wake_kept.go の putWakesLocked）。
// 利用者が送り先の参加者の AI に話しかけても消さない（承認のつもりの話しかけもあるので）。
// 送り先の参加者が参加者でなくなったら、同じワークルームに入った参加者へ移し、いなければ捨てて送り手に知らせる（leavers.go）。
// 送り手のホストとのペアリングを解いたときは、知らせを送らずに消す（運ぶ先が無いので）。記録は置き場所に残す（常駐を起動し直しても残る。resident_kept.go）。
// 送り先の参加者 1 人の承認待ちは wakeQueueMax 件までで、超えたら古い物から捨てて送り手に知らせる。
// 変わったら全部の窓に pending-messages（承認待ちの並び。PendingMessage の並び）で知らせる。
//
//	POST /api/message/approve {"id"}  {"ok": true}、または {"ok": false, "reason": "not-pending"}
//	POST /api/message/cancel  {"id"}  同じ答え
//
// キャンセルは、取り消す封筒の id（Envelope.Cancel）と本文の頭を載せた封筒で送り手のホストへ運び、
// そのホストが送り手に知らせる（sendCancelToHost・receiveCancelHeld）。

import (
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net/http"
	"os"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/storage"
)

// PendingMessage は承認待ち 1 件（ほかのホストから届いた AI 間メッセージ 1 通）。
// id は封筒の id、receiver は送り先の参加者の id、senderRoom は送り手のワークルームの名前、
// senderHost は送り手のホスト id で senderHostName はそのホストエイリアス、body は本文、at は届いた時刻
type PendingMessage struct {
	ID             string `json:"id"`
	Receiver       string `json:"receiver"`
	SenderRoom     string `json:"senderRoom"`
	SenderHost     string `json:"senderHost"`
	SenderHostName string `json:"senderHostName"`
	Body           string `json:"body"`
	At             string `json:"at"`
}

// pendingMessage は承認待ち 1 件と、承認・キャンセルに要る内部の値
type pendingMessage struct {
	PendingMessage
	toRoom string // 送り先のワークルームの名前
	// undelivered は、送り手のホストが、承認されずに終わったら（キャンセル・上限で捨てる・送り先の参加者が抜ける）届かなかった結果の先を行うか（peer_payload.go）
	undelivered bool
	// failed は、承認されずに終わったら行う届かなかった結果の先（ほかのホストが行ったレシーバーが、このホストの中へ返した 1 通だけ）
	failed *pendingReceive
	reply  *replyWait // 返事を待つ 1 通なら、届けたときに覚える物（receiver.go）
	pinned bool       // 送り先の参加者を名指した 1 通か（引き継いだ参加者へ移さない）
}

// rallyKey は、承認・キャンセルで数を 0 に戻す AI ラリーの向き（rally.go）
func (p pendingMessage) rallyKey() rallyKey {
	return rallyKey{fromHost: p.SenderHost, fromRoom: p.SenderRoom, to: p.Receiver}
}

// needsApproval は、届いた AI 間メッセージ d を、利用者が承認するまで送り先の参加者に渡さないか: ほかのホストから届いて、利用者の頼みの印が付かない物
func needsApproval(d delivery) bool { return d.peer != "" && !d.asUser }

// pendingOf は、ほかのホストから届いた AI 間メッセージ d の、承認待ちの形
func pendingOf(d delivery) pendingMessage {
	return pendingMessage{
		PendingMessage: PendingMessage{
			ID:             d.envelope.ID,
			Receiver:       d.to,
			SenderRoom:     d.envelope.From.Workroom,
			SenderHost:     d.peer,
			SenderHostName: d.host,
			Body:           d.envelope.Text,
			At:             storage.Stamp(time.Now()),
		},
		toRoom:      d.envelope.To.Workroom,
		undelivered: d.envelope.Undelivered,
		failed:      d.failed,
		reply:       replyWaitOf(d),
		pinned:      d.pinned,
	}
}

// gistMax は、キャンセルの知らせに添える本文の頭の長さ（字）。AI 間メッセージの行には封筒の id が無いので、どの 1 通かを本文で示す
const gistMax = 60

// gistOf は、本文 body の頭（gistMax 字まで。長ければ … で切る）
func gistOf(body string) string {
	body = fullMarked(body) // 切ったときに印が片方だけ残らないよう、文に埋めた印は先に外す
	if r := []rune(body); len(r) > gistMax {
		return string(r[:gistMax]) + "…"
	}
	return body
}

// enqueuePeerMessage は、ほかのホストから届いた 1 通 p を、利用者の頼みの印を付けて送り先の参加者のキューに入れる
// （unapproved は、利用者が承認したのでなく、送り手のホストが as-user なので渡す物か。h.mu を持って呼ぶ）
func (h *Hub) enqueuePeerMessage(p pendingMessage, unapproved bool) {
	head := remoteMessageHead(p.SenderRoom, p.SenderHostName, true)
	body := h.messageBodyHeld(p.ID, p.Body, p.Receiver, p.reply)
	it := wakeItem{participant: p.Receiver, kind: wakeMessage, line: head + " " + body, head: head, body: body, peer: p.SenderHost, asUser: true,
		envelope: p.ID, fromRoom: p.SenderRoom, toRoom: p.toRoom, gist: gistOf(p.Body), pinned: p.pinned, failed: p.failed, undelivered: p.undelivered}
	if unapproved {
		it.unapproved = &p
	}
	h.enqueueWake(it)
}

// cancelledSenderLine は、キャンセルされた AI 間メッセージ id（本文の頭 gist）を送り手に流す 1 行（to は送り先のワークルームの名前、host はそのホストのホストエイリアス）
func cancelledSenderLine(id, gist, to, host string) string {
	return noticeHead + "the user cancelled message " + id + " you sent to AI " + quote(to) + " on host " + quote(host) + ": " + quote(gist) + "; that AI did not get it"
}

// pendingListHeld は、承認待ちの並び（画面に出す形）
func (h *Hub) pendingListHeld() []PendingMessage {
	out := make([]PendingMessage, 0, len(h.pending))
	for _, p := range h.pending {
		out = append(out, p.PendingMessage)
	}
	return out
}

// pendingChangedHeld は、変わった承認待ちの並びを全部の窓に知らせ、置き場所に残す（h.mu を持って呼ぶ）
func (h *Hub) pendingChangedHeld() {
	h.broadcast("pending-messages", h.pendingListHeld())
	kept := make([]keptPending, 0, len(h.pending))
	for _, p := range h.pending {
		kept = append(kept, keepPending(p))
	}
	putResident(h.store, pendingRecord, kept, &h.pendingKept)
}

// pendingRecord は、置き場所の常駐だけが持つ記録のうち、承認待ちの名前
const pendingRecord = "pending-messages"

// keptPending は、置き場所に残す承認待ち 1 件（pendingMessage の全部）
type keptPending struct {
	PendingMessage
	ToRoom      string       `json:"toRoom,omitempty"`
	Undelivered bool         `json:"undelivered,omitempty"`
	Reply       *keptReply   `json:"reply,omitempty"`
	Pinned      bool         `json:"pinned,omitempty"`
	Failed      *keptReceive `json:"failed,omitempty"`
}

func keepPending(p pendingMessage) keptPending {
	k := keptPending{PendingMessage: p.PendingMessage, ToRoom: p.toRoom, Undelivered: p.undelivered, Pinned: p.pinned, Failed: keepFailed(p.failed)}
	if p.reply != nil {
		r := keepReply(p.ID, *p.reply)
		k.Reply = &r
	}
	return k
}

func (k keptPending) pending() pendingMessage {
	p := pendingMessage{PendingMessage: k.PendingMessage, toRoom: k.ToRoom, undelivered: k.Undelivered, pinned: k.Pinned, failed: k.Failed.failed()}
	if k.Reply != nil {
		w := k.Reply.wait()
		p.reply = &w
	}
	return p
}

// loadPending は、置き場所に残した承認待ちを読み込む（h を作るときに呼ぶ）
func (h *Hub) loadPending() error {
	var kept []keptPending
	body, err := loadResident(h.store, pendingRecord, &kept)
	if err != nil || body == nil {
		return err
	}
	for _, k := range kept {
		h.pending = append(h.pending, k.pending())
	}
	h.pendingKept = body
	return nil
}

// settleKeptMessages は、読み込んだキュー・承認待ち・返事を待つ覚えを、同じ 1 通がどれか 1 つだけにあるように揃える（h を作るとき、読み込んだあとに呼ぶ）。
// 印の付いた行と承認待ちの両方にあれば、承認の途中で止まった物なので承認待ちを外す。印の無い行と両方にあれば、承認の前なので行を外し、
// 返事を待つ覚えは承認待ちに持たせる
func (h *Hub) settleKeptMessages() {
	marked := map[string]bool{}
	for _, q := range h.wakeQueue {
		for _, it := range q {
			if it.kind == wakeMessage && it.envelope != "" && it.asUser {
				marked[it.envelope] = true
			}
		}
	}
	if len(h.takePendingHeld(func(p pendingMessage) bool { return marked[p.ID] })) > 0 {
		h.pendingChangedHeld()
	}
	waiting := map[string]bool{}
	for i := range h.pending {
		p := &h.pending[i]
		waiting[p.ID] = true
		if w, ok := h.replies.get(p.ID); ok {
			p.reply = &w
			h.replies.forget(p.ID)
		}
	}
	for id, q := range maps.Clone(h.wakeQueue) {
		h.putWakesLocked(id, slices.DeleteFunc(q, func(it wakeItem) bool { return it.kind == wakeMessage && waiting[it.envelope] }))
	}
}

// takePendingHeld は、match に当たる承認待ちを外して返す（残りは順を守る。h.mu を持って呼ぶ）
func (h *Hub) takePendingHeld(match func(pendingMessage) bool) []pendingMessage {
	var gone []pendingMessage
	kept := h.pending[:0]
	for _, p := range h.pending {
		if match(p) {
			gone = append(gone, p)
		} else {
			kept = append(kept, p)
		}
	}
	h.pending = kept
	return gone
}

// addPendingHeld は、承認待ち added を入れて、画面に知らせる（h.mu を持って呼ぶ）。
// 送り先の参加者 1 人の分が wakeQueueMax 件を超えたら、その送り先の参加者の古い物から捨てて、送り手に知らせる
func (h *Hub) addPendingHeld(added pendingMessage) {
	h.pending = append(h.pending, added)
	n := 0
	for _, p := range h.pending {
		if p.Receiver == added.Receiver {
			n++
		}
	}
	for over := n - wakeQueueMax; over > 0; over-- {
		for i, p := range h.pending {
			if p.Receiver == added.Receiver {
				h.pending = append(h.pending[:i], h.pending[i+1:]...)
				h.endUnapprovedHeld(p, dropOverflow)
				break
			}
		}
	}
	h.pendingChangedHeld()
}

// dropGonePendingHeld は、送り先の参加者が参加者でなくなった承認待ちを捨てて、送り手に知らせる（引き継いだ参加者へ移した物は残る。h.mu を持って呼ぶ）
func (h *Hub) dropGonePendingHeld() {
	if len(h.pending) == 0 {
		return
	}
	joined, err := h.readJoinedParticipantsHeld()
	if err != nil {
		return
	}
	gone := h.takePendingHeld(func(p pendingMessage) bool { return !joined[p.Receiver] })
	for _, p := range gone {
		h.endUnapprovedHeld(p, dropLeft)
	}
	if len(gone) > 0 {
		h.pendingChangedHeld()
	}
}

// endCancelled は、承認待ちのまま終わった訳のうち、利用者がキャンセルした（ほかは dropLeft・dropOverflow）
const endCancelled = "cancelled"

// endUnapprovedHeld は、並びから外した承認待ち p が、承認されないまま訳 why で終わったことを、送り手に知らせる。このホストが届かなかった結果の先を持つ物は、それを行う。
// キャンセルと、送り手のホストが届かなかった結果の先を行う物は、キャンセルの知らせの封筒で運ぶ。運ぶのは常駐の鍵を放したところで（ほかのホストの答えを、鍵を持ったまま待たない。h.mu を持って呼ぶ）
func (h *Hub) endUnapprovedHeld(p pendingMessage, why string) {
	switch {
	case p.failed != nil:
		h.runUndeliveredHeld(*p.failed, notApproved)
	case why == endCancelled || p.undelivered:
		go h.sendCancelToHost(p, "")
	case p.SenderRoom != "":
		go h.sendDroppedToHost(p.SenderHost, droppedNotice{ID: p.ID, Why: why})
	}
}

// takeAnsweredHeld は、利用者が答えた承認待ち id を外し、画面に知らせて、AI ラリーの数を 0 に戻す（h.mu を持って呼ぶ）
func (h *Hub) takeAnsweredHeld(id string) {
	for _, p := range h.takePendingHeld(func(p pendingMessage) bool { return p.ID == id }) {
		delete(h.rallies, p.rallyKey())
	}
	h.pendingChangedHeld()
}

// pendingHeld は、承認待ち id（無ければ偽。h.mu を持って呼ぶ）
func (h *Hub) pendingHeld(id string) (pendingMessage, bool) {
	i := slices.IndexFunc(h.pending, func(p pendingMessage) bool { return p.ID == id })
	if i < 0 {
		return pendingMessage{}, false
	}
	return h.pending[i], true
}

// ApprovePending は、承認待ち id を承認する: その 1 通を、利用者の頼みとして送り先の参加者に届け、AI ラリーの数を 0 に戻す。無ければ偽
func (h *Hub) ApprovePending(id string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	p, ok := h.pendingHeld(id)
	if !ok {
		return false
	}
	// 先にキューへ入れる（途中で常駐が止まっても 1 通が消えない。両方に残った物は settleKeptMessages が揃える）
	h.enqueuePeerMessage(p, false)
	h.takeAnsweredHeld(id)
	if p.SenderRoom == "" {
		// 送り手がそのホストの利用者なら、送り先の AI ラリーの数も 0 に戻す（利用者が手を入れたとみなす）
		h.rallyResetHeld(p.Receiver)
	}
	return true
}

// CancelPending は、承認待ち id をキャンセルする: 送り先の参加者には何も届けず、送り手に知らせ、AI ラリーの数を 0 に戻す。無ければ偽
func (h *Hub) CancelPending(id string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	p, ok := h.pendingHeld(id)
	if !ok {
		return false
	}
	h.takeAnsweredHeld(id)
	h.endUnapprovedHeld(p, endCancelled)
	return true
}

// sendCancelToHost は、ほかのホストの送り手へ、承認待ち p をキャンセルしたことか、承認したか承認の要らない p を受け取られる前に捨てたこと（訳 dropped）を封筒で運ぶ（届かなくても、こちらの動きは変えず、常駐のログに残す）
func (h *Hub) sendCancelToHost(p pendingMessage, dropped string) {
	e := h.entrance.Load()
	// 送り手がそのホストの利用者なら、知らせる AI がいない（届かなかった結果の先を行うなら、それに知らせる）
	if e == nil || (p.SenderRoom == "" && !p.undelivered) {
		return
	}
	env := Envelope{
		ID:      newEnvelopeID(),
		From:    WorkroomAddress{Host: e.config.Identity.HostID, Workroom: p.toRoom},
		To:      WorkroomAddress{Host: p.SenderHost, Workroom: p.SenderRoom},
		Text:    gistOf(p.Body), // 送り手のホストは送った本文を持たないので、どの 1 通かを示す頭を運ぶ
		SentAt:  storage.Stamp(time.Now()),
		Sender:  "ai", // 送り手は、取り消された元の 1 通の送り先の参加者の AI
		Cancel:  p.ID,
		Dropped: dropped,
		// 送り手のホストは、届かなかった結果の先を行い、送り手の AI には知らせない
		Undelivered: p.undelivered,
	}
	// 届かず、あとで通り得るなら、未配達のメッセージ（ホスト接続待ち）として持つ（held_message.go）
	if sent := h.carryOrHold(e, delivery{envelope: env, toHost: p.SenderHost, host: p.SenderHostName}, time.Now()); !sent.OK {
		fmt.Fprintln(os.Stderr, stamp(), "the cancel of message", p.ID, "did not reach host", p.SenderHostName+":", sent.Reason, sent.Detail)
	}
}

// receiveCancelHeld は、ほかのホスト（ホストエイリアス host）から届いた、キャンセルを運ぶ封筒 env を、送り先（このホストの送り手）の参加者 to に知らせる。
// 同じ id の封筒は 1 度だけ（h.mu を持って呼ぶ）
func (h *Hub) receiveCancelHeld(to string, env Envelope, host string) {
	if !h.markSeenHeld(env.ID) {
		return
	}
	if env.Dropped != "" {
		h.sentAway.forget(sentAwayKey(env.From.Host, env.Cancel))
		h.enqueueWake(wakeItem{participant: to, kind: wakeDropped, line: droppedLine(env.From.Workroom, host, gistOf(env.Text), env.Dropped), peer: env.From.Host, cancelEnvelope: env.ID})
		return
	}
	h.enqueueWake(wakeItem{participant: to, kind: wakeMessageCancelled, line: cancelledSenderLine(env.Cancel, gistOf(env.Text), env.From.Workroom, host), peer: env.From.Host, cancelEnvelope: env.ID})
}

// approveMessage と cancelMessage は、画面の口（承認・キャンセル）。答えは ok か not-pending
func (o Options) approveMessage(w http.ResponseWriter, r *http.Request) {
	o.pendingAnswer(w, r, o.Hub.ApprovePending)
}

func (o Options) cancelMessage(w http.ResponseWriter, r *http.Request) {
	o.pendingAnswer(w, r, o.Hub.CancelPending)
}

// pendingAnswer は、{"id"} を読んで do に渡し、答えを返す
func (o Options) pendingAnswer(w http.ResponseWriter, r *http.Request, do func(id string) bool) {
	var req struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&req); err != nil || req.ID == "" {
		http.Error(w, "the body must be {\"id\"}", http.StatusBadRequest)
		return
	}
	if !do(req.ID) {
		writeJSON(w, map[string]any{"ok": false, "reason": "not-pending"})
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}
