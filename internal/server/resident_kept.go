package server

// 常駐だけが持つ記録のうち、常駐を起動し直しても残す物を、置き場所の resident_records に記録の名前ごとに書く・読む。
// 記録を変えるたびに残す形を作り、前に書いた形と違うときだけ書く（書けなければログに残し、メモリの記録はそのまま使う）。
// 読めない記録は捨てて、ログに残す

import (
	"encoding/json"
	"fmt"
	"math"
	"os"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// putResident は、記録 name の残す形 v を、前に書いた形 last と違えば書き、last を書いた形にする（守る鍵は呼ぶ側が持つ）
func putResident(store storage.Storage, name string, v any, last *json.RawMessage) {
	body, err := json.Marshal(v)
	if err == nil && string(body) == string(*last) {
		return
	}
	if err == nil {
		err = store.PutResidentRecord(user, name, body)
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "could not save the %s: %v\n", name, err)
		return
	}
	*last = body
}

// loadResident は、記録 name を v に読み、読めたら書いた形を返す（無い・読めないなら nil。読めない記録はログに残す）
func loadResident(store storage.Storage, name string, v any) (json.RawMessage, error) {
	body, err := store.ResidentRecord(user, name)
	if err != nil || body == nil {
		return nil, err
	}
	if err := json.Unmarshal(body, v); err != nil {
		fmt.Fprintf(os.Stderr, "could not read the kept %s (dropped it): %v\n", name, err)
		return nil, nil
	}
	return body, nil
}

// 置き場所の常駐だけが持つ記録のうち、リプライを待つ 1 通と、承認を待つかもしれない 1 通と、ほかのホストから受けた封筒と、ほかのホストへ運んだ 1 通の控えの名前
const (
	repliesRecord          = "reply-waits"
	undeliveredWaitsRecord = "approval-waits"
	receivedRecord         = "received-envelopes"
	sentAwayRecord         = "sent-away"
)

// keptReply は、置き場所に残すリプライを待つ 1 通（封筒の id と replyWait）
type keptReply struct {
	ID        string                     `json:"id"`
	To        engine.ReceiverDestination `json:"to"`
	Recipient string                     `json:"recipient,omitempty"`
	Plugin    string                     `json:"plugin,omitempty"`
	Peer      string                     `json:"peer,omitempty"`
}

func keepReply(id string, w replyWait) keptReply {
	return keptReply{ID: id, To: w.to, Recipient: w.recipient, Plugin: w.plugin, Peer: w.peer}
}

func (k keptReply) wait() replyWait {
	return replyWait{to: k.To, recipient: k.Recipient, plugin: k.Plugin, peer: k.Peer}
}

// loadReplies は、置き場所に残したリプライを待つ 1 通を、入れた順に読み込み、変えたら書くようにする（h を作るときに呼ぶ）
func (h *Hub) loadReplies() error {
	h.replies.changed = h.saveRepliesLocked
	var kept []keptReply
	body, err := loadResident(h.store, repliesRecord, &kept)
	if err != nil || body == nil {
		return err
	}
	for _, k := range kept {
		h.replies.load(k.ID, k.wait())
	}
	h.repliesKept = body
	return nil
}

// saveRepliesLocked は、リプライを待つ 1 通を、前に書いた物と違えば置き場所に書く（h.mu を持って呼ぶ）
func (h *Hub) saveRepliesLocked() {
	kept := []keptReply{}
	h.replies.each(func(id string, w replyWait) {
		kept = append(kept, keepReply(id, w))
	})
	putResident(h.store, repliesRecord, kept, &h.repliesKept)
}

// keptReceive は、置き場所に残す、届かなかった結果の先 pendingReceive（ほかのホストへ運んだ 1 通の覚えならその鍵も。キューの 1 通と承認待ちが持つ物は鍵が無い）。
// 1 つの頼みから広がる数（spent）は覚えた時点の数で残し、行う前に決まった断り（failed）は残さない（行うときに理由を書く）
type keptReceive struct {
	ToHost      string                      `json:"toHost,omitempty"`
	Key         string                      `json:"key,omitempty"`
	Envelope    string                      `json:"envelope,omitempty"`
	To          engine.ReceiverDestination  `json:"to"`
	Args        json.RawMessage             `json:"args,omitempty"`
	Participant string                      `json:"participant,omitempty"`
	PairedHost  string                      `json:"pairedHost,omitempty"`
	From        engine.PayloadSender        `json:"from"`
	InReplyTo   string                      `json:"inReplyTo,omitempty"`
	Hops        int                         `json:"hops,omitempty"`
	FromWindow  bool                        `json:"fromWindow,omitempty"`
	Spent       int                         `json:"spent,omitempty"`
	Undelivered *engine.ReceiverDestination `json:"undelivered,omitempty"`
	Plugin      string                      `json:"plugin,omitempty"`
}

func keepReceive(key string, r pendingReceive) keptReceive {
	k := keptReceive{Key: key, ToHost: r.toHost, Envelope: r.envelope, To: r.to, Args: r.args, Participant: r.participant, PairedHost: r.pairedHost, From: r.from,
		InReplyTo: r.inReplyTo, Hops: r.hops, FromWindow: r.fromWindow, Undelivered: r.undelivered, Plugin: r.plugin}
	if r.spent != nil {
		k.Spent = *r.spent
	}
	return k
}

func (k keptReceive) receive() pendingReceive {
	spent := k.Spent
	return pendingReceive{toHost: k.ToHost, envelope: k.Envelope, to: k.To, args: k.Args, participant: k.Participant, pairedHost: k.PairedHost, from: k.From,
		inReplyTo: k.InReplyTo, hops: k.Hops, fromWindow: k.FromWindow, spent: &spent, undelivered: k.Undelivered, plugin: k.Plugin}
}

// keepFailed は、キューの 1 通か承認待ちが持つ、届かなかった結果の先 r の残す形（無ければ nil）
func keepFailed(r *pendingReceive) *keptReceive {
	if r == nil {
		return nil
	}
	k := keepReceive("", *r)
	return &k
}

// failed は、残した届かなかった結果の先 k（無ければ nil）
func (k *keptReceive) failed() *pendingReceive {
	if k == nil {
		return nil
	}
	r := k.receive()
	return &r
}

// loadUndeliveredWaits は、置き場所に残した承認を待つかもしれない 1 通を、入れた順に読み込み、変えたら書くようにする（h を作るときに呼ぶ）
func (h *Hub) loadUndeliveredWaits() error {
	h.undeliveredWaits.changed = h.saveUndeliveredWaitsLocked
	var kept []keptReceive
	body, err := loadResident(h.store, undeliveredWaitsRecord, &kept)
	if err != nil || body == nil {
		return err
	}
	for _, k := range kept {
		h.undeliveredWaits.load(k.Key, k.receive())
	}
	h.undeliveredWaitsKept = body
	return nil
}

// saveUndeliveredWaitsLocked は、承認を待つかもしれない 1 通を、前に書いた物と違えば置き場所に書く（h.mu を持って呼ぶ）
func (h *Hub) saveUndeliveredWaitsLocked() {
	kept := []keptReceive{}
	h.undeliveredWaits.each(func(key string, r pendingReceive) {
		kept = append(kept, keepReceive(key, r))
	})
	putResident(h.store, undeliveredWaitsRecord, kept, &h.undeliveredWaitsKept)
}

// keptSentAway は、置き場所に残す、ほかのホストへ運んだ 1 通の控え（鍵と sentAway）
type keptSentAway struct {
	Key  string `json:"key"`
	From string `json:"from"`
	To   string `json:"to"`
	Gist string `json:"gist"`
}

// loadSentAway は、置き場所に残した、ほかのホストへ運んだ 1 通の控えを、入れた順に読み込み、変えたら書くようにする（h を作るときに呼ぶ）
func (h *Hub) loadSentAway() error {
	h.sentAway.changed = h.saveSentAwayLocked
	var kept []keptSentAway
	body, err := loadResident(h.store, sentAwayRecord, &kept)
	if err != nil || body == nil {
		return err
	}
	for _, k := range kept {
		h.sentAway.load(k.Key, sentAway{from: k.From, to: k.To, gist: k.Gist})
	}
	h.sentAwayKept = body
	return nil
}

// saveSentAwayLocked は、ほかのホストへ運んだ 1 通の控えを、前に書いた物と違えば置き場所に書く（h.mu を持って呼ぶ）
func (h *Hub) saveSentAwayLocked() {
	kept := []keptSentAway{}
	h.sentAway.each(func(key string, s sentAway) {
		kept = append(kept, keptSentAway{Key: key, From: s.from, To: s.to, Gist: s.gist})
	})
	putResident(h.store, sentAwayRecord, kept, &h.sentAwayKept)
}

// receivedPerHost は、二度行わないために覚えておく、1 つのホストから受けたレシーバー宛ての封筒の数
const receivedPerHost = 1000

// receivedID は、ほかのホスト Host から届いた封筒の id
type receivedID struct {
	Host string `json:"host"`
	ID   string `json:"id"`
}

func (r receivedID) key() string { return r.Host + "\n" + r.ID }

// keepReceivedHeld は、封筒 r を受けた物として覚える。同じホストの物が receivedPerHost 件を超えたら、そのホストの古い物から忘れる（h.mu を持って呼ぶ）
func (h *Hub) keepReceivedHeld(r receivedID) {
	n, oldest := 0, ""
	h.received.each(func(key string, had receivedID) {
		if had.Host != r.Host {
			return
		}
		if n == 0 {
			oldest = key
		}
		n++
	})
	if n >= receivedPerHost {
		h.received.forget(oldest)
	}
	h.received.keep(r.key(), r, math.MaxInt)
}

// loadReceived は、置き場所に残した受けた封筒を、入れた順に読み込み、変えたら書くようにする（h を作るときに呼ぶ）
func (h *Hub) loadReceived() error {
	h.received.changed = h.saveReceivedLocked
	var kept []receivedID
	body, err := loadResident(h.store, receivedRecord, &kept)
	if err != nil || body == nil {
		return err
	}
	for _, r := range kept {
		h.received.load(r.key(), r)
	}
	h.receivedKept = body
	return nil
}

// saveReceivedLocked は、受けた封筒を、前に書いた物と違えば置き場所に書く（h.mu を持って呼ぶ）
func (h *Hub) saveReceivedLocked() {
	kept := []receivedID{}
	h.received.each(func(_ string, r receivedID) { kept = append(kept, r) })
	putResident(h.store, receivedRecord, kept, &h.receivedKept)
}
