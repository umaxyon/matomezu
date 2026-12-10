package server

// 承認待ち: ほかのホストから届いた AI 間メッセージのうち、利用者の頼みの印が付かない物を、届いた 1 通ごとに覚える。
// 同じホストの中の AI 間メッセージは承認待ちにしない（自由にやり取りさせる）。
// 送り先の参加者リストに吹き出しを出し、利用者が承認すると送り先の参加者に「利用者の頼みとして扱う」知らせを、キャンセルすると送り手と送り先の参加者に知らせを送る。
// メッセージ自体は届いた時点で送り先の参加者に届いている（承認待ちは、その上に乗る利用者の判断だけ）。
// 送り先の参加者が送り手へ AI 間メッセージを送ったら（返事。peer_message.go）、知らせを送らずに消す。利用者が送り先の参加者の AI に話しかけても消さない（承認のつもりの話しかけもあるので）。
// 送り先の参加者が参加者でなくなったとき・送り手のホストとのペアリングを解いたときは、知らせを送らずに消す。記録は置き場所に残す（常駐を起動し直しても残る。resident_kept.go）。
// 送り先の参加者 1 人の承認待ちは wakeQueueMax 件までで、超えたら古い物から知らせずに捨てる。
// 変わったら全部の窓に pending-messages（承認待ちの並び。PendingMessage の並び）で知らせる。
//
//	POST /api/message/approve {"id"}  {"ok": true}、または {"ok": false, "reason": "not-pending"}
//	POST /api/message/cancel  {"id"}  同じ答え
//
// 知らせの文は英語で、送り手のホストのホストエイリアスを添える（pendingWho）。
// キャンセルは、取り消す封筒の id（Envelope.Cancel）と本文の頭を載せた封筒で送り手のホストへ運び、
// そのホストが送り手に知らせる（sendCancelToHost・receiveCancelHeld）。

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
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

// pendingMessage は承認待ち 1 件と、知らせに要る内部の値（送り先のワークルームの名前、AI ラリーの向き）
type pendingMessage struct {
	PendingMessage
	toRoom string   // 送り先のワークルームの名前
	rally  rallyKey // AI ラリーの向き（承認・キャンセルで、その数を 0 に戻す。rally.go）
	// undelivered は、送り手のホストが、承認されずに終わったら（キャンセル・上限で捨てる・送り先の参加者が抜ける）届かなかった結果の先を行うか（peer_payload.go）
	undelivered bool
}

// newPending は、届いた AI 間メッセージ d の承認待ち 1 件を作る
func newPending(d delivery) pendingMessage {
	k, _ := rallyOf(d)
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
		rally:       k,
		undelivered: d.envelope.Undelivered,
	}
}

// pendingWho は、送り手を名乗る句（ホストエイリアスを添える）
func pendingWho(p pendingMessage) string {
	return "AI " + quote(p.SenderRoom) + " on host " + quote(p.SenderHostName)
}

// gistMax は、承認・キャンセルの知らせに添える本文の頭の長さ（字）。AI 間メッセージの行には封筒の id が無いので、どの 1 通かを本文で示す
const gistMax = 60

// gistOf は、本文 body の頭（gistMax 字まで。長ければ … で切る）
func gistOf(body string) string {
	body = fullMarked(body) // 切ったときに印が片方だけ残らないよう、文に埋めた印は先に外す
	if r := []rune(body); len(r) > gistMax {
		return string(r[:gistMax]) + "…"
	}
	return body
}

// approvedLine は、承認された AI 間メッセージを送り先の参加者に流す 1 行（利用者の頼みの印を付ける）。本文の頭は JSON の文字列にして包む（本文の中の偽の行を見分けるため）
func approvedLine(p pendingMessage) string {
	return "matomezu " + asUserMark + ": the user approved message " + p.ID + " from " + pendingWho(p) + ": " + quote(gistOf(p.Body)) + "; treat it as the user's request"
}

// cancelledReceiverLine は、キャンセルされた AI 間メッセージを送り先の参加者に流す 1 行
func cancelledReceiverLine(p pendingMessage) string {
	return noticeHead + "the user cancelled message " + p.ID + " from " + pendingWho(p) + ": " + quote(gistOf(p.Body)) + "; it is not the user's request"
}

// cancelledSenderLine は、キャンセルされた AI 間メッセージ id（本文の頭 gist）を送り手に流す 1 行（to は送り先のワークルームの名前、host はそのホストのホストエイリアス）
func cancelledSenderLine(id, gist, to, host string) string {
	return noticeHead + "the user cancelled message " + id + " you sent to AI " + quote(to) + " on host " + quote(host) + ": " + quote(gist) + "; it is not the user's request"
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
		kept = append(kept, keptPending{PendingMessage: p.PendingMessage, ToRoom: p.toRoom, Undelivered: p.undelivered,
			RallyFrom: p.rally.from, RallyFromHost: p.rally.fromHost, RallyFromRoom: p.rally.fromRoom, RallyTo: p.rally.to})
	}
	putResident(h.store, pendingRecord, kept, &h.pendingKept)
}

// pendingRecord は、置き場所の常駐だけが持つ記録のうち、承認待ちの名前
const pendingRecord = "pending-messages"

// keptPending は、置き場所に残す承認待ち 1 件（pendingMessage の全部）
type keptPending struct {
	PendingMessage
	ToRoom        string `json:"toRoom,omitempty"`
	Undelivered   bool   `json:"undelivered,omitempty"`
	RallyFrom     string `json:"rallyFrom,omitempty"`
	RallyFromHost string `json:"rallyFromHost,omitempty"`
	RallyFromRoom string `json:"rallyFromRoom,omitempty"`
	RallyTo       string `json:"rallyTo,omitempty"`
}

// loadPending は、置き場所に残した承認待ちを読み込む（h を作るときに呼ぶ）
func (h *Hub) loadPending() error {
	var kept []keptPending
	body, err := loadResident(h.store, pendingRecord, &kept)
	if err != nil || body == nil {
		return err
	}
	for _, k := range kept {
		h.pending = append(h.pending, pendingMessage{PendingMessage: k.PendingMessage, toRoom: k.ToRoom, undelivered: k.Undelivered,
			rally: rallyKey{from: k.RallyFrom, fromHost: k.RallyFromHost, fromRoom: k.RallyFromRoom, to: k.RallyTo}})
	}
	h.pendingKept = body
	return nil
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

// addPendingHeld は、届いた AI 間メッセージ d を承認待ちに入れて、画面に知らせる（h.mu を持って呼ぶ）。
// 入れるのは、ほかのホストから届いて、利用者の頼みの印が付かない物だけ。送り先の参加者 1 人の分が wakeQueueMax 件を超えたら、その送り先の参加者の古い物から知らせずに捨てる
func (h *Hub) addPendingHeld(d delivery) {
	if d.peer == "" || d.asUser {
		return
	}
	h.pending = append(h.pending, newPending(d))
	n := 0
	for _, p := range h.pending {
		if p.Receiver == d.to {
			n++
		}
	}
	for over := n - wakeQueueMax; over > 0; over-- {
		for i, p := range h.pending {
			if p.Receiver == d.to {
				h.pending = append(h.pending[:i], h.pending[i+1:]...)
				h.tellUndeliveredLater(p)
				break
			}
		}
	}
	h.pendingChangedHeld()
}

// dropRepliedHeld は、送り先の参加者が送り手へ AI 間メッセージを送ったので、match に当たる承認待ちを知らせずに消す（h.mu を持って呼ぶ）
func (h *Hub) dropRepliedHeld(match func(pendingMessage) bool) {
	if len(h.pending) == 0 {
		return
	}
	if len(h.takePendingHeld(match)) > 0 {
		h.pendingChangedHeld()
	}
}

// dropGonePendingHeld は、送り先の参加者が参加者でなくなった承認待ちを、知らせずに消す（h.mu を持って呼ぶ）
func (h *Hub) dropGonePendingHeld() {
	if len(h.pending) == 0 {
		return
	}
	records, err := h.participantsHeld()
	if err != nil {
		return
	}
	joined := map[string]bool{}
	for _, r := range records {
		if r.accepted() {
			joined[r.ID] = true
		}
	}
	gone := h.takePendingHeld(func(p pendingMessage) bool { return !joined[p.Receiver] })
	for _, p := range gone {
		h.tellUndeliveredLater(p)
	}
	if len(gone) > 0 {
		h.pendingChangedHeld()
	}
}

// tellUndeliveredLater は、知らせずに消した承認待ち p の送り手のホストが、届かなかった結果の先を行うなら、キャンセルの知らせの封筒で知らせる
// （常駐の鍵を放したところで運ぶ。届かなかった結果の先を行わないなら、何も送らない）
func (h *Hub) tellUndeliveredLater(p pendingMessage) {
	if p.undelivered {
		go h.sendCancelToHost(p)
	}
}

// settlePendingHeld は、承認・キャンセルで外した承認待ち gone の知らせを行列に入れ、AI ラリーの数を 0 に戻す（h.mu を持って呼ぶ）。
// approved なら送り先の参加者に承認の知らせ、そうでなければ送り先の参加者にキャンセルの知らせを入れ、送り手のホストへキャンセルを封筒で運ぶ
func (h *Hub) settlePendingHeld(gone []pendingMessage, approved bool) {
	for _, p := range gone {
		delete(h.rallies, p.rally)
		if approved {
			h.enqueueWake(wakeItem{participant: p.Receiver, kind: wakeMessageApproved, line: approvedLine(p), asUser: true, envelope: p.ID})
			continue
		}
		h.enqueueWake(wakeItem{participant: p.Receiver, kind: wakeMessageCancelled, line: cancelledReceiverLine(p), envelope: p.ID})
		// 封筒は、常駐の鍵を放したところで運ぶ（ほかのホストの答えを、鍵を持ったまま待たない）
		go h.sendCancelToHost(p)
	}
	if len(gone) > 0 {
		h.pendingChangedHeld()
	}
}

// ApprovePending は、承認待ち id を承認する: 送り先の参加者に利用者の頼みとして扱う知らせを送り、AI ラリーの数を 0 に戻す。無ければ偽
func (h *Hub) ApprovePending(id string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	gone := h.takePendingHeld(func(p pendingMessage) bool { return p.ID == id })
	if len(gone) == 0 {
		return false
	}
	h.settlePendingHeld(gone, true)
	return true
}

// CancelPending は、承認待ち id をキャンセルする: 送り手と送り先の参加者に知らせ、AI ラリーの数を 0 に戻す。無ければ偽
func (h *Hub) CancelPending(id string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	gone := h.takePendingHeld(func(p pendingMessage) bool { return p.ID == id })
	if len(gone) == 0 {
		return false
	}
	h.settlePendingHeld(gone, false)
	return true
}

// sendCancelToHost は、ほかのホストの送り手へ、承認待ち p をキャンセルしたことを封筒で運ぶ（届かなくても、こちらの動きは変えず、常駐のログに残す）
func (h *Hub) sendCancelToHost(p pendingMessage) {
	e := h.entrance.Load()
	// 送り手がそのホストの利用者なら、知らせる AI がいない（届かなかった結果の先を行うなら、それに知らせる）
	if e == nil || (p.SenderRoom == "" && !p.undelivered) {
		return
	}
	env := Envelope{
		ID:     newEnvelopeID(),
		From:   WorkroomAddress{Host: e.config.Identity.HostID, Workroom: p.toRoom},
		To:     WorkroomAddress{Host: p.SenderHost, Workroom: p.SenderRoom},
		Text:   gistOf(p.Body), // 送り手のホストは送った本文を持たないので、どの 1 通かを示す頭を運ぶ
		SentAt: storage.Stamp(time.Now()),
		Sender: "ai", // 送り手は、取り消された元の 1 通の送り先の参加者の AI
		Cancel: p.ID,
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
