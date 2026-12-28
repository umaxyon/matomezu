package server

// 外れた参加者に待たせていた物: 参加者がワークルームから外れたとき、その参加者の起こす知らせのキューを、その場で片付ける（キューの stale は見張りとして残る）。
// 同じアクションで、同じワークルームに別の参加者が入った（利用者が「続ける」で引き継がせた）なら、ワークルームへ送られた物
// （AI 間メッセージ・利用者が送り手の matomezu ペイロード・常駐メッセージ・AI の応えを待つ物の知らせ・承認待ちと、移す 1 通に付くリプライを待つ覚え）を、
// 送った順のまま入った参加者へ移す。前の参加者だけに向けた物（参加の答え・AI ラリーの知らせ・版を上げる頼み・送り先の参加者を名指した 1 通）は捨てる。
// ほかの外れ方（利用者が外した・セッションが終わった・前のワークルームを消して新しく始めた）では、全部を捨てる。
// AI が送り手の AI 間メッセージを、受け取られる前に捨てたら（キューの上限で押し出したときも）、送り手の AI に知らせる: 同じホストなら送り手の参加者に起こす知らせ、
// ほかのホストなら送り手のホストへ POST /peer/v1/message-dropped で運び、そのホストが送り手のワークルームの AI に知らせる（答えは待たず、届かなければ知らせない）。
// 届かなかった結果の先を書いた matomezu ペイロードは、知らせずに、送ったホストがその先を行う（tellDroppedHeld）。ほかのホストへは、つながらなければ送り直すよう、
// キャンセルの知らせの封筒に捨てた訳（Envelope.Dropped）を載せて運ぶ。
// 承認待ちのまま捨てた 1 通は、承認待ちの片付け（pending_message.go）が送り手のホストに知らせる
//
// 運ぶのは封筒の id と訳だけで、知らせの文は送り手のホストが、運んだ 1 通の控え（sentAway）から作る（ペアリングした相手が、こちらの AI への知らせに文を差し込めない）。
// 控えに無い id（古い物から忘れた物・ほかのホストへ送った物）は知らせない。控えは置き場所に残す（起動し直しても残る。resident_kept.go）。知らせる相手は、送った参加者がまだ受け入れ済みのときだけその参加者
//
//	POST /peer/v1/message-dropped {"id", "why"}  {}。why は left（送り先の AI が受け取る前に外れた）か overflow（送り先に待つ知らせが多すぎた）。形の合わない物は 400

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/peer"
)

// 捨てた訳（送り手への知らせの文と、ほかのホストへ運ぶ値）
const (
	dropLeft     = "left"     // 送り先の AI が、受け取る前にワークルームから外れた
	dropOverflow = "overflow" // 送り先に待つ知らせが多すぎて、古い物から押し出した
)

// dropReason は、捨てた訳 why の文（知らない訳なら空）
func dropReason(why string) string {
	switch why {
	case dropLeft:
		return "that AI left the workroom before taking it"
	case dropOverflow:
		return "too many notices were waiting for that AI"
	}
	return ""
}

// droppedUndelivered は、受け取られる前に捨てた 1 通の、届かなかった結果（訳 why は説明に書く）
func droppedUndelivered(why string) Performed {
	return Performed{OK: false, Reason: reasonDropped, Detail: "the payload was dropped before the AI took it: " + dropReason(why)}
}

// droppedLine は、送り先のワークルーム to（ほかのホストならホストエイリアス host）へ送った、本文の頭 gist の AI 間メッセージを捨てた事を、送り手に流す 1 行
func droppedLine(to, host, gist, why string) string {
	where := "AI " + quote(to)
	if host != "" {
		where += " on host " + quote(host)
	}
	return noticeHead + "your message to " + where + " was dropped before that AI took it (" + dropReason(why) + "): " + quote(gist) + "; send it again if it is still needed"
}

// movable は、外れた参加者のキューの知らせ it を、同じワークルームに入った参加者へ移すか
func movable(it wakeItem) bool {
	switch it.kind {
	case wakeMessage:
		return !it.pinned
	case wakeHost, wakeAwaiting:
		return true
	}
	return false
}

// settleLeaversHeld は、アクションが消した参加者 leaving（消す前の中身）のキューを片付ける: 同じワークルームに入った参加者がいれば移せる物を移し、ほかは捨てる。
// 要求中だった参加者のキュー（参加の答え）は、その会話に伝えるまで残す。通り道に貸している物は、結果を待つ（渡せずに戻ったら dropReturnedHeld で捨てる）（h.mu を持って呼ぶ）
func (h *Hub) settleLeaversHeld(leaving map[string]participantRecord) {
	if len(leaving) == 0 {
		return
	}
	records, err := h.participantsHeld()
	if err != nil {
		fmt.Fprintln(os.Stderr, "could not read the participants to settle the notices of those who left:", err)
		return
	}
	ids := make([]string, 0, len(leaving))
	for id := range leaving {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	pendingMoved := false
	for _, id := range ids {
		s := leaving[id]
		if !s.accepted() {
			continue
		}
		successor := ""
		if s.State == stateJoined && s.Workroom != "" {
			for _, r := range records {
				if r.accepted() && r.Workroom == s.Workroom && r.ID != id {
					successor = r.ID
					break
				}
			}
		}
		var kept, carried []wakeItem
		moved := map[string]bool{}
		for _, it := range h.wakeQueue[id] {
			switch {
			case it.lentTo != 0:
				kept = append(kept, it)
			case !it.replied.IsZero(): // 呼び出しの結果に載せた物は、渡せたとする
			case successor != "" && movable(it):
				if it.kind == wakeMessage && it.envelope != "" {
					moved[it.envelope] = true
				}
				carried = append(carried, it)
			default:
				h.tellDroppedHeld(it, dropLeft)
			}
		}
		h.putWakesLocked(id, kept)
		if successor == "" {
			continue
		}
		for _, it := range carried {
			it.participant, it.replyOnly, it.pointed, it.notBefore = successor, false, false, time.Time{}
			it.heldBy, it.lentWith = 0, 0
			it.unheard, it.wokenAt, it.unread = false, time.Time{}, false
			h.enqueueWake(it)
		}
		for i := range h.pending {
			if h.pending[i].Receiver == id && !h.pending[i].pinned {
				h.pending[i].Receiver = successor
				pendingMoved = true
			}
		}
		var repliesMoved []string
		h.replies.each(func(k string, w replyWait) {
			if w.recipient == id && moved[k] {
				repliesMoved = append(repliesMoved, k)
			}
		})
		for _, k := range repliesMoved {
			w, _ := h.replies.get(k)
			w.recipient = successor
			h.replies.replace(k, w)
		}
	}
	if pendingMoved {
		h.pendingChangedHeld()
	}
}

// dropReturnedHeld は、外れた参加者 id のキューに残っていた（外れたときに通り道に貸していた）知らせのうち、渡せずに戻った物を捨てて、送り手に知らせる。
// 参加者がまだ受け入れ済みなら何もしない（h.mu を持って呼ぶ）
func (h *Hub) dropReturnedHeld(id string) {
	q := h.wakeQueue[id]
	if len(q) == 0 || h.acceptedHeld(id) {
		return
	}
	var kept []wakeItem
	for _, it := range q {
		if it.lentTo != 0 {
			kept = append(kept, it)
			continue
		}
		if !it.replied.IsZero() {
			continue
		}
		h.tellDroppedHeld(it, dropLeft)
	}
	h.putWakesLocked(id, kept)
}

// tellDroppedHeld は、受け取られる前に捨てた知らせ it の、届かなかった結果の先を行う: このホストが持つ物は行い、
// 送り手のホストが持つ物はキャンセルの知らせの封筒で知らせる。先を書いていない、AI が送り手の物は、捨てた訳 why を送り手の AI に知らせる（h.mu を持って呼ぶ）
func (h *Hub) tellDroppedHeld(it wakeItem, why string) {
	if it.kind != wakeMessage || (it.fromRoom == "" && it.failed == nil && !it.undelivered) {
		return
	}
	logWake("%d (%s) for participant %s dropped (%s)", it.seq, it.kind, it.participant, why)
	if it.failed != nil {
		h.runUndeliveredHeld(*it.failed, droppedUndelivered(why))
		return
	}
	if it.undelivered {
		label := ""
		if e := h.entrance.Load(); e != nil {
			label, _, _ = e.peers.labelOf(it.peer)
		}
		go h.sendCancelToHost(pendingMessage{PendingMessage: PendingMessage{ID: it.envelope, SenderRoom: it.fromRoom, SenderHost: it.peer, SenderHostName: label, Body: it.gist},
			toRoom: it.toRoom, undelivered: true}, why)
		return
	}
	if it.peer != "" {
		go h.sendDroppedToHost(it.peer, droppedNotice{ID: it.envelope, Why: why})
		return
	}
	if it.from == "" || it.from == it.participant || !h.acceptedHeld(it.from) {
		return
	}
	h.enqueueWake(wakeItem{participant: it.from, kind: wakeDropped, line: droppedLine(it.toRoom, "", it.gist, why)})
}

// acceptedHeld は、参加者 id が受け入れ済みか（h.mu を持って呼ぶ）
func (h *Hub) acceptedHeld(id string) bool {
	records, err := h.participantsHeld()
	if err != nil {
		return false
	}
	return slices.ContainsFunc(records, func(r participantRecord) bool { return r.ID == id && r.accepted() })
}

// droppedNotice は、ほかのホストの AI が送った AI 間メッセージを、受け取られる前に捨てた知らせ（送り手のホストへ運ぶ形）
type droppedNotice struct {
	ID  string `json:"id"`  // 捨てた封筒の id
	Why string `json:"why"` // dropLeft・dropOverflow
}

// sentAway は、ほかのホストへ運んだ（届いていないと確かな物を除く）、AI が送り手の AI 間メッセージの控え（捨てたかキャンセルしたと知らされたときに、送り手に流す文を作る）
type sentAway struct {
	from string // 送り手の参加者 id
	to   string // 送り先のワークルームの名前（送り先のホストの）
	gist string // 本文の頭
}

// sentAwayKey は、ホスト hostID へ運んだ封筒 id の控えの鍵
func sentAwayKey(hostID, id string) string { return hostID + ":" + id }

// sentAwayHost は、控えの鍵 k のホスト id
func sentAwayHost(k string) string { host, _, _ := strings.Cut(k, ":"); return host }

// takeSentAwayHeld は、ホスト hostID へ運んだ封筒 id の控えを取り出す（同じ 1 通は 1 度だけ。控えに無い・送り手が受け入れ済みでなければ偽。h.mu を持って呼ぶ）
func (h *Hub) takeSentAwayHeld(hostID, id string) (sentAway, bool) {
	key := sentAwayKey(hostID, id)
	sent, ok := h.sentAway.get(key)
	if !ok {
		return sentAway{}, false
	}
	h.sentAway.forget(key)
	return sent, h.acceptedHeld(sent.from)
}

// keepSentAwayHeld は、ほかのホストへ運ぶ 1 通 d が、AI が送り手の AI 間メッセージなら控えを持つ（h.mu を持って呼ぶ）
func (h *Hub) keepSentAwayHeld(d delivery) {
	e := d.envelope
	if e.Sender != "ai" || d.from == "" || e.To.Workroom == "" || e.Cancel != "" {
		return
	}
	h.sentAway.keep(sentAwayKey(d.toHost, e.ID), sentAway{from: d.from, to: e.To.Workroom, gist: gistOf(e.Text)}, seenEnvelopesMax)
}

// sendDroppedToHost は、ホスト hostID へ、捨てた知らせ n を運ぶ（答えは待たない。届かなければログに書くだけ。h.mu を持たずに呼ぶ）
func (h *Hub) sendDroppedToHost(hostID string, n droppedNotice) {
	e := h.entrance.Load()
	if e == nil {
		return
	}
	c, base, ok := h.peerTarget(e, hostID)
	if !ok {
		fmt.Fprintln(os.Stderr, stamp(), "could not tell host", hostID[:min(16, len(hostID))], "that message", n.ID, "was dropped: it is not reachable")
		return
	}
	resp, err := c.Post(base+peer.DroppedPath, "application/json", bytes.NewReader(mustJSON(n)))
	if err != nil {
		fmt.Fprintln(os.Stderr, stamp(), "could not tell host", hostID[:min(16, len(hostID))], "that message", n.ID, "was dropped:", err)
		return
	}
	resp.Body.Close()
}

// peerDropped は、ペアリングしたホストから、このホストの AI が送った AI 間メッセージを捨てた知らせを受ける口。送り手のワークルームに今いる AI に知らせる
func (h *Hub) peerDropped(w http.ResponseWriter, r *http.Request) {
	fromHost, _ := peer.RequestHost(r)
	var n droppedNotice
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, envelopeBodyMax)).Decode(&n); err != nil ||
		!fitsEnvelopeID(n.ID) || dropReason(n.Why) == "" {
		http.Error(w, "bad notice", http.StatusBadRequest)
		return
	}
	h.receiveDropped(fromHost, n)
	writeJSON(w, struct{}{})
}

// receiveDropped は、ホスト fromHost から届いた、捨てた知らせ n を受ける（h.mu を持たずに呼ぶ）
func (h *Hub) receiveDropped(fromHost string, n droppedNotice) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.tellSentDroppedHeld(fromHost, n)
}

// tellSentDroppedHeld は、ホスト fromHost が捨てた 1 通 n を、控えにある送り手の参加者に流す（控えに無い・送り手が受け入れ済みでなければ何もしない。
// 同じ封筒の知らせは 1 度だけ。h.mu を持って呼ぶ）
func (h *Hub) tellSentDroppedHeld(fromHost string, n droppedNotice) {
	e := h.entrance.Load()
	if e == nil {
		return
	}
	sent, ok := h.takeSentAwayHeld(fromHost, n.ID)
	if !ok {
		return
	}
	label, _, _ := e.peers.labelOf(fromHost)
	h.enqueueWake(wakeItem{participant: sent.from, kind: wakeDropped, line: droppedLine(sent.to, label, sent.gist, n.Why), peer: fromHost})
}
