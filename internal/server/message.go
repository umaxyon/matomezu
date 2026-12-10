package server

// AI 間メッセージ: 参加が確定した AI が、ほかのワークルームの参加者へ、利用者を介さずに送る文。郵便とは別物で、ブックもレコードも変えない。
// MCP の send_message はアクションを通さずに送り、レコードが対象のアクションの run が返す matomezu ペイロードのうち、AI が送り手の物も AI 間メッセージになる（送り手は行った参加者。アクションバルクが通ったときだけ送る。payloadDeliveries。利用者が送り手の物は AI 間メッセージでなく、同じ封筒で送り先に届ける）。
// 常駐は封筒（Envelope）を送り先の参加者の、起こす知らせの行列に入れ、受け取られるまで持つ（watch.go）。送り先は送り先のホストが受けた時点の参加者で、その参加者が受け入れ済みでなくなったら捨てる（引き継いだ参加者には渡さない）。
// 送り手は呼び出しの参加の id から決め、引数では受けない（偽れない）。送り先はワークルームの名前で指す。
// 封筒の形（id・送り手・送り先・本文・送った時刻。送り手と送り先はホスト id とワークルームの名前）は、マシンをまたいで運ぶときも変えない。id で重なりを見分け、同じ封筒は二度入れない
//
// host を付けると、ペアリングしたホストのワークルームへ運ぶ（peer_message.go）。届かず、あとで通り得るなら、未配達のメッセージとして持つ（held_message.go）。
// アクションが返す matomezu ペイロードがほかのホストへ運ばれるのは peer_payload.go
//
//	POST /api/ai/message {"to", "host"?, "text"}  {"ok": true, "queued": true, "delivers"}（未配達のメッセージとして持ったら delivers は host-returns）、または断った理由 {"ok": false, "reason", "detail"}
//	  断る理由: not-joined（送り手の参加が確定していない）・unknown-recipient（その名前のワークルームが無いか、参加が確定した参加者がいない。detail に送れる名前）・to-self（自分のワークルーム）・
//	  unknown-host（そのホストエイリアスのペアリングしたホストが無い。detail に送れるホストエイリアス）・unreachable（相手が受けなかったか、鍵が合わないか、未配達のメッセージが上限を超えた。届いていない）・protocol-mismatch（そのホストと常駐間通信プロトコルの版が合わない。届いていない。detail にどちらを更新するか）・host-closed（このホストが「ほかのホストとつなぐ」を切にしているか、入でも入口が開いていない。detail にどちらか）。
//	  つながらない・答えが無い・そのホストに matomezu の画面が 1 つも開いていない（no-window）ときは断らずに持つ

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// WorkroomAddress は、封筒の送り手か送り先: どのホストの、どのワークルームか（利用者が送り手の物と、レシーバー宛ての物は、ワークルームが空）。
// 送り先の参加者は、送り先のホストが受けたときに引く（送り手のホストは知らない）
type WorkroomAddress struct {
	Host     string `json:"host"`     // ホスト id（自分のホストも自分の id）
	Workroom string `json:"workroom"` // ワークルームの名前
}

// Envelope は封筒: matomezu ペイロードか AI 間メッセージ 1 通を運ぶ形。ほかのホストへは、返事（InReplyTo）とキャンセルの知らせ（Cancel）も運ぶ
type Envelope struct {
	ID     string          `json:"id"`
	From   WorkroomAddress `json:"from"`
	To     WorkroomAddress `json:"to"`
	Text   string          `json:"text"`
	SentAt string          `json:"sentAt"`
	Rally  int             `json:"rally,omitempty"` // ほかのホストへ送る物の、送り手の AI の利用者トリガートークの後に、その送り先へ送った何通目か（rally.go。載せないホストもある）
	// Cancel は、ほかのホストへ運ぶ、キャンセルの知らせの封筒だけが持つ: 送り先（送り手の AI）が送った封筒の、利用者がキャンセルした id。Text はその本文の頭（pending_message.go）
	Cancel string `json:"cancel,omitempty"`
	// Sender は送り手の種類（ai か user。どの封筒も書く）。user なら送り手はそのホストの利用者で、From.Workroom は空。ここから下は matomezu ペイロードを運ぶ封筒の値（peer_payload.go）
	Sender string `json:"sender"`
	// Receiver は、レシーバー宛ての封筒の送り先のレシーバー（To.Workroom は空）で、Args はその引数。返事の封筒（InReplyTo）も Args に返事の引数を持つ
	Receiver *engine.ReceiverDestination `json:"receiver,omitempty"`
	Args     json.RawMessage             `json:"args,omitempty"`
	// Plugin は、その 1 通を返したアクションのプラグイン（受けるレシーバーの Received.plugin）
	Plugin string `json:"plugin,omitempty"`
	// Hops と Spent は、レシーバーの鎖の段数と、鎖の元の頼みから送るまでに行うと決めたレシーバーの数（受けたホストが引き継ぐ）
	Hops  int `json:"hops,omitempty"`
	Spent int `json:"spent,omitempty"`
	// Reply は、受けた AI がこの 1 通に返事できるか（返事を受けるレシーバーは送り手のホストが覚える）
	Reply bool `json:"reply,omitempty"`
	// InReplyTo は、返事の封筒だけが持つ: 返事した元の封筒の id
	InReplyTo string `json:"inReplyTo,omitempty"`
	// Undelivered は、承認待ちのまま終わったら（キャンセル・上限で捨てる・送り先の参加者が抜ける）、キャンセルの知らせの封筒で送り手のホストへ知らせてほしいか
	Undelivered bool `json:"undelivered,omitempty"`
	// Assets は、レシーバー宛ての封筒が添えるアセットの id。受けたホストは、レシーバーを行う前に、送ったホストへ取りに行く（peer_asset.go）
	Assets []string `json:"assets,omitempty"`
}

// MessageRequest は AI 間メッセージを送る頼み。Participant は呼び出しに付いていた参加の id
type MessageRequest struct {
	To   string `json:"to"`
	Host string `json:"host"` // 送り先のホストエイリアス（ペアリングしたホスト。空なら自分のホスト）
	Text string `json:"text"`
	// ReplyTo は、返事なら、返す元の封筒の id（To・Host・Text は使わず、Args をその 1 通の返事を受けるレシーバーの引数にする。receiver.go）
	ReplyTo     string          `json:"replyTo,omitempty"`
	Args        json.RawMessage `json:"args,omitempty"`
	Participant string          `json:"-"`
}

// MessageSent は送った結果。断ったら OK は false で、Reason と Detail に理由
type MessageSent struct {
	OK       bool   `json:"ok"`
	Queued   bool   `json:"queued,omitempty"`
	Delivers string `json:"delivers,omitempty"` // 受けたとき: aiwire.DeliversNow・aiwire.DeliversNextCall・aiwire.DeliversUnknown
	// Alive は、受けたときに、送り先の AI が生きていたか（roomAlive・roomLapsed。ほかのホストが答えなければ roomUnknown。list_workrooms の alive と同じ）
	Alive  string `json:"alive,omitempty"`
	Reason string `json:"reason,omitempty"`
	Detail string `json:"detail,omitempty"`
	// Result は、返事を受けたレシーバーの結果（返事のときだけ）
	Result json.RawMessage `json:"result,omitempty"`
}

// deliversTo は、参加者 id に受けた AI 間メッセージが、いつ渡るか（h.mu を持って呼ぶ）
func (h *Hub) deliversTo(id string) string {
	if h.wakeReachLocked(id) == engine.WakeReaches {
		return aiwire.DeliversNow
	}
	return aiwire.DeliversNextCall
}

// queuedFor は、参加者 id への AI 間メッセージを受けた答え（h.mu を持って呼ぶ）
func (h *Hub) queuedFor(id string) MessageSent {
	alive := roomLapsed
	if ok, err := h.aliveLocked(id, time.Now()); err == nil && ok {
		alive = roomAlive
	}
	return MessageSent{OK: true, Queued: true, Delivers: h.deliversTo(id), Alive: alive}
}

// seenEnvelopesMax は、重なりを見分けるために覚えておく封筒の id の数
const seenEnvelopesMax = 1000

// occupants は、ワークルームの id → 参加が確定した（準備中でない）参加者の id（h.mu を持って呼ぶ）
func (h *Hub) occupants(records []participantRecord) map[string]string {
	occupant := map[string]string{}
	for _, r := range records {
		if r.State == stateJoined && r.Workroom != "" && h.participantNotes[r.ID].ready() {
			occupant[r.Workroom] = r.ID
		}
	}
	return occupant
}

// payloadDeliveries は、アクションバルクが返した matomezu ペイロード payloads を、行った者（AI なら参加者 participant）から送る封筒と、あとで行うレシーバー宛ての 1 通にする（h.mu を持って呼ぶ）。
// 行ったのが、画面の利用者（sc.byWindow）でも、参加の確定した AI でもなければ、バルクを断る答えを返す（常駐が利用者として行うアクションは送れない）。
// ワークルーム宛てで、参加の確定したほかの参加者がいない（レシーバーの run が返した物は、行った AI 自身でもよい。Participant を書いたなら、その参加者でない）とき、AI ラリーの上限を超えるとき、
// レシーバー宛てで段数の上限か、1 つの頼みから広がるレシーバーの数の上限（receivesMax）を超えるとき、NoRecipient が skip・report のその 1 通は送らず（report なら、行った者への知らせの行を返す）、ほかはバルクを断る答えを返す（AI ラリーなら送り先には止めた事を知らせる。rally.go）。
// 利用者が送り手の物は、利用者の頼みの印を付け、AI ラリーに数えない。レシーバーの run が、行った AI 自身に返した物も、AI ラリーに数えない
func (h *Hub) payloadDeliveries(payloads []engine.Payload, actor *engine.Actor, participant string, sc sendChain, now time.Time) ([]delivery, []pendingReceive, []string, *Performed) {
	if len(payloads) == 0 {
		return nil, nil, nil, nil
	}
	if sc.spent == nil {
		sc.spent = new(int)
	}
	// ペアリングしたホストが行ったレシーバーの run が返した物は、受けた 1 通の送り手（そのホストの利用者か AI）から送った物とみなし、
	// ワークルーム宛ては、そのホストから届いた物と同じに、そのホストの requests・承認待ち・AI ラリーに従う。送れるのは、このホストの中だけ
	var fromHost *pairedFrom
	if actor != nil && actor.Kind == "paired-host" {
		var refused *Performed
		if fromHost, refused = h.pairedFromHeld(actor.HostID, sc); refused != nil {
			return nil, nil, nil, refused
		}
	}
	fromUser := fromHost == nil && (actor == nil || actor.Kind != "ai")
	if fromUser && !sc.byWindow {
		return nil, nil, nil, &Performed{OK: false, Reason: reasonRefused, Detail: "only the user on a screen or an AI whose request to join was accepted sends payloads"}
	}
	if fromHost == nil && !fromUser && actor.Workroom == "" {
		return nil, nil, nil, &Performed{OK: false, Reason: "not-joined", Detail: "only an AI whose request to join was accepted sends AI messages"}
	}
	records, err := h.participantsHeld()
	if err != nil {
		return nil, nil, nil, &Performed{OK: false, Reason: reasonRefused, Detail: err.Error()}
	}
	rooms, err := h.workroomsHeld()
	if err != nil {
		return nil, nil, nil, &Performed{OK: false, Reason: reasonRefused, Detail: err.Error()}
	}
	occupant := h.occupants(records)
	from, fromRoom, asUser := "", "", true
	sender := engine.PayloadSender{Kind: "user"}
	if fromHost != nil {
		asUser, sender = fromHost.asUser, fromHost.sender
	} else if !fromUser {
		from = occupant[actor.Workroom]
		if from == "" {
			return nil, nil, nil, &Performed{OK: false, Reason: "not-joined", Detail: "only an AI whose request to join was accepted sends AI messages"}
		}
		fromRoom = actor.Workroom
		asUser = h.chosenAdminWorkroomHeld(actor.Workroom)
		sender = engine.PayloadSender{Kind: "ai", Workroom: roomName(rooms, fromRoom)}
	}
	self := h.selfHostID()
	envelopes := make([]delivery, 0, len(payloads))
	var receives []pendingReceive
	var unsentLines []string  // noRecipient が report で送らなかった 1 通ごとの、行った者への知らせ
	ahead := map[string]int{} // 送り先の参加者ごとの、このバルクで先に送る数
	for _, m := range payloads {
		// ホストエイリアスは、どの断りより先に引く（引けないのは書き方の誤りなので、届かなかった結果の先を書いていてもバルクを断る）
		if m.To.Host != "" {
			id, refused := h.hostIDByLabelHeld(m.To.Host)
			if refused != nil {
				return nil, nil, nil, refused
			}
			m.To.HostID = id
		}
		hops := 0
		if sc.inReceiver {
			hops = sc.hops + 1
		}
		r := pendingReceive{envelope: m.ID, participant: participant, pairedHost: fromHost.id(), from: sender, hops: hops, fromWindow: fromUser, spent: sc.spent,
			undelivered: m.Undelivered, plugin: m.Plugin}
		// 届けられないとき: undelivered を書いた 1 通は、バルクを止めずに、あとで届かなかった結果の先を行う。skip は送らない。report は送らずに知らせの行を返す。ほかはバルクを断る
		unsent := func(why Performed) *Performed {
			switch {
			case m.Undelivered != nil:
				why.Detail = strings.TrimSuffix(why.Detail, "; nothing was changed")
				f := r
				f.failed = &why
				receives = append(receives, f)
			case m.NoRecipient == "skip":
			case m.NoRecipient == "report":
				unsentLines = append(unsentLines, unsentText(m, why))
			default:
				return &why
			}
			return nil
		}
		if m.To.Receiver != "" {
			over := ""
			switch {
			case hops > hopLimit:
				over = hopLimitDetail(m.To.Receiver)
			case *sc.spent+len(receives) >= receivesMax:
				over = receivesMaxDetail(m.To.Receiver)
			}
			if over != "" {
				if refused := unsent(Performed{OK: false, Reason: reasonHopLimit, Detail: over}); refused != nil {
					return nil, nil, nil, refused
				}
				continue
			}
		}
		if m.To.HostID != "" {
			if r.envelope == "" {
				r.envelope = newEnvelopeID()
			}
			var failed *pendingReceive
			if m.Undelivered != nil {
				f := r
				failed = &f
			}
			d, why := h.toHostHeld(m, r.envelope, sender, from, roomName(rooms, fromRoom), fromHost != nil, failed, now)
			if why != nil {
				why.Detail += "; nothing was changed"
				if refused := unsent(*why); refused != nil {
					return nil, nil, nil, refused
				}
				continue
			}
			if m.To.Receiver != "" {
				// ほかのホストのレシーバーはそのホストで行うので、段数と、ここまでに行うと決めたレシーバーの数（この 1 通を足す）を封筒に載せて引き継ぐ
				*sc.spent++
				d.envelope.Hops, d.envelope.Spent = hops, *sc.spent+len(receives)
			}
			envelopes = append(envelopes, d)
			continue
		}
		if m.To.Receiver != "" {
			r.to, r.args = engine.ReceiverDestination{Receiver: m.To.Receiver, On: m.To.On}, m.Args
			receives = append(receives, r)
			continue
		}
		room := roomIDByName(rooms, m.To.Workroom)
		to := occupant[room]
		if room == "" || (room == fromRoom && !sc.inReceiver) || to == "" || (m.To.Participant != "" && m.To.Participant != to) {
			if refused := unsent(Performed{OK: false, Reason: reasonNoRecipient, Detail: "no other AI has joined the workroom " + m.To.Workroom + " now, so the payload to it cannot be sent; nothing was changed"}); refused != nil {
				return nil, nil, nil, refused
			}
			continue
		}
		id := m.ID
		if id == "" {
			id = newEnvelopeID()
		}
		d := delivery{to: to, from: from, asUser: asUser && to != from, fromUser: fromUser, unrallied: to == from, reply: m.ReplyReceiver, plugin: m.Plugin, pinned: m.To.Participant != "", envelope: Envelope{
			ID:     id,
			From:   WorkroomAddress{Host: self, Workroom: roomName(rooms, fromRoom)},
			To:     WorkroomAddress{Host: self, Workroom: m.To.Workroom},
			Text:   m.Text,
			SentAt: storage.Stamp(now),
			Sender: sender.Kind,
		}}
		if fromHost != nil {
			// そのホストから届いた物と同じに届ける（そのホストの利用者からの物は AI ラリーに数えない）
			d.peer, d.host, d.limit, d.asUser, d.unrallied = fromHost.hostID, fromHost.label, fromHost.limit, fromHost.asUser, sender.Kind == "user"
			d.envelope.From = WorkroomAddress{Host: fromHost.hostID, Workroom: sender.Workroom}
		}
		if !fromUser && !d.unrallied && h.rallyOver(d, ahead[to]) {
			h.rallyStop(d)
			_, limit := rallyOf(d)
			if refused := unsent(Performed{OK: false, Reason: reasonRallyLimit, Detail: rallyStoppedDetail(m.To.Workroom, limit) + "; nothing was changed"}); refused != nil {
				return nil, nil, nil, refused
			}
			continue
		}
		ahead[to]++
		envelopes = append(envelopes, d)
	}
	*sc.spent += len(receives)
	return envelopes, receives, unsentLines, nil
}

// unsentText は、noRecipient が report の 1 通 m を送らなかった（理由 why）ことを、行った者に知らせる文
func unsentText(m engine.Payload, why Performed) string {
	to := "the workroom " + m.To.Workroom
	if m.To.Receiver != "" {
		to = "the receiver " + m.To.Receiver
	}
	text := "the payload to " + to + " was not sent (" + why.Reason
	if d := strings.TrimSuffix(why.Detail, "; nothing was changed"); d != "" {
		text += ": " + d
	}
	return text + ")"
}

// roomIDByName は、名前が name のワークルームの id（無ければ空）
func roomIDByName(rooms []workroomRecord, name string) string {
	for _, r := range rooms {
		if r.Name == name {
			return r.ID
		}
	}
	return ""
}

// SendMessage は、参加者 req.Participant から、ワークルーム req.To の参加者へ AI 間メッセージを送る
func (h *Hub) SendMessage(req MessageRequest, now time.Time) (MessageSent, error) {
	if req.ReplyTo != "" {
		return h.replyTo(req)
	}
	records, err := h.records()
	if err != nil {
		return MessageSent{}, err
	}
	rooms, err := h.workrooms()
	if err != nil {
		return MessageSent{}, err
	}
	held := h.sendHeld(records, rooms, req, now)
	switch {
	case held.toHost:
		// ほかのホストへは、常駐の鍵を放してから運ぶ（待つ間にほかの頼みを止めないため）
		return h.sendToHost(held.from, held.fromID, req, now), nil
	case held.noRecipient:
		return MessageSent{Reason: "unknown-recipient", Detail: h.noRecipientDetail(req.To, held.open)}, nil
	}
	return held.sent, nil
}

// sendHeld の答え: 決まった答え sent か、ほかのホストへ運ぶ（toHost。送り手のワークルームの名前 from）か、送り先がいない（noRecipient。このホストの送れる先 open）
type sendDecision struct {
	sent        MessageSent
	toHost      bool
	from        string
	fromID      string // ほかのホストへ運ぶ送り手の参加者の id
	noRecipient bool
	open        []string
}

// sendHeld は、h.mu を持って、送り手を確かめ、このホストの送り先に届けるか、h.mu の外でする事を返す（断りの句は写しを読むので、鍵を放してから作る）
func (h *Hub) sendHeld(records []participantRecord, rooms []workroomRecord, req MessageRequest, now time.Time) sendDecision {
	h.mu.Lock()
	defer h.mu.Unlock()
	occupant := h.occupants(records) // ワークルームの id → 参加が確定した（準備中でない）参加者の id
	from, refused := h.senderHeld(records, occupant, req.Participant)
	if refused != nil {
		return sendDecision{sent: *refused}
	}
	if req.Host != "" {
		return sendDecision{toHost: true, from: roomName(rooms, from.Workroom), fromID: from.ID}
	}
	var to *workroomRecord
	var open []string
	for i, room := range rooms {
		if _, ok := occupant[room.ID]; ok && room.ID != from.Workroom {
			open = append(open, room.Name)
		}
		if room.Name == req.To {
			to = &rooms[i]
		}
	}
	if to != nil && to.ID == from.Workroom {
		return sendDecision{sent: MessageSent{Reason: "to-self", Detail: "that is your own workroom"}}
	}
	if to == nil || occupant[to.ID] == "" {
		return sendDecision{noRecipient: true, open: open}
	}
	self := h.selfHostID()
	if !h.deliver(delivery{to: occupant[to.ID], from: from.ID, asUser: h.chosenAdminWorkroomHeld(from.Workroom), envelope: Envelope{
		ID:     newEnvelopeID(),
		From:   WorkroomAddress{Host: self, Workroom: roomName(rooms, from.Workroom)},
		To:     WorkroomAddress{Host: self, Workroom: to.Name},
		Text:   req.Text,
		SentAt: storage.Stamp(now),
		Sender: "ai",
	}}) {
		return sendDecision{sent: rallyRefusal(to.Name, rallyLocalLimit)}
	}
	return sendDecision{sent: h.queuedFor(occupant[to.ID])}
}

// delivery は、封筒と、それを入れる送り先の参加者（送り先のホストが引いた物）。ほかのホストから届いた物は、送り手のホストエイリアスと、印を付けるか（requests が as-user か）も
type delivery struct {
	envelope Envelope
	to       string // 参加者の id
	from     string // 送り手の参加者の id（ほかのホストから届いた物は空）
	host     string // 送り手のホストエイリアス（同じホストの中なら空）
	peer     string // 送り手のホスト id（同じホストの中なら空）
	asUser   bool   // 利用者の頼みの印を付けるか（送り手のホストの requests が as-user か、送り手がこのホストの管理者か利用者。管理者のレシーバーが行った AI 自身へ送る物には付けない）
	fromUser bool   // 送り手が画面の利用者か（AI ラリーに数えず、送り先の AI ラリーの数を 0 に戻す）
	// unrallied は、AI ラリーに数えない物か: レシーバーの run が、行った AI 自身に返した物（AI とレシーバーの往復）と、ほかのホストの利用者が送り手の物
	unrallied bool
	// reply は、返事を受けるレシーバー（このホストのアクションが返した、replyReceiver を書いた matomezu ペイロードだけ。封筒には載せず、ほかのホストへは返事を待つかだけを運ぶ。receiver.go）
	reply  *engine.ReceiverDestination
	plugin string // その 1 通を返したアクションのプラグイン（返事を受けるレシーバーの Received.plugin）
	limit  int    // ほかのホストから届いた物の、AI ラリーの上限（送り手のホストの rallyLimit）
	// toHost は、ほかのホストへ運ぶ 1 通の、送り先のホスト id（host はそのホストエイリアス）。failed は、運べなかったときに行う届かなかった結果の先（peer_payload.go）
	toHost string
	failed *pendingReceive
	// pinned は、送り先の参加者を名指した 1 通か（matomezu ペイロードの送り先の Participant。引き継いだ参加者へ移さない）
	pinned bool
}

// senderHeld は、参加者 participant が送り手になれるなら、その参加者のレコード。なれなければ断る答え（h.mu を持って呼ぶ）
func (h *Hub) senderHeld(records []participantRecord, occupant map[string]string, participant string) (*participantRecord, *MessageSent) {
	for i, r := range records {
		if r.Workroom != "" && occupant[r.Workroom] == r.ID && r.ID == participant {
			return &records[i], nil
		}
	}
	return nil, &MessageSent{Reason: "not-joined", Detail: "only an AI whose request to join was accepted can send messages (call join first)"}
}

// markSeenHeld は、封筒の id を入れた物として覚え（seenEnvelopesMax 件まで。古い物から忘れる）、初めて見た id なら真を返す（h.mu を持って呼ぶ）
func (h *Hub) markSeenHeld(id string) bool {
	if _, seen := h.seenEnvelopes.get(id); seen {
		return false
	}
	h.seenEnvelopes.keep(id, struct{}{}, seenEnvelopesMax)
	return true
}

// deliver は、封筒 d.envelope を送り先の参加者 d.to の行列に入れる。同じ id の封筒は二度入れない。
// AI ラリーの上限を超える物は入れずに偽を返す（rally.go）（h.mu を持って呼ぶ）
func (h *Hub) deliver(d delivery) bool {
	e := d.envelope
	if _, seen := h.seenEnvelopes.get(e.ID); seen {
		return true
	}
	if d.fromUser {
		h.markSeenHeld(e.ID)
		h.rallyResetHeld(d.to)
		head := userPayloadHead()
		body := h.replyBody(d)
		h.enqueueWake(wakeItem{participant: d.to, kind: wakeMessage, line: head + " " + body, head: head, body: body, asUser: true, envelope: e.ID, toRoom: e.To.Workroom, gist: gistOf(e.Text), pinned: d.pinned})
		return true
	}
	if !d.unrallied && !h.rallyPasses(d) {
		return false
	}
	if d.peer != "" && e.Sender == "user" {
		// ほかのホストの利用者が送り手の物も、届いたら送り先の AI ラリーの数を 0 に戻す（利用者が手を入れたとみなす）
		h.rallyResetHeld(d.to)
	}
	h.markSeenHeld(e.ID)
	head := messageHead(e.From.Workroom, d.asUser)
	if d.peer != "" {
		head = remoteMessageHead(e.From.Workroom, d.host, d.asUser)
	}
	body := h.replyBody(d)
	it := wakeItem{participant: d.to, kind: wakeMessage, line: head + " " + body, head: head, body: body, peer: d.peer, asUser: d.asUser,
		envelope: e.ID, toRoom: e.To.Workroom, gist: gistOf(e.Text), pinned: d.pinned, undelivered: e.Undelivered}
	if e.Sender == "ai" {
		it.from, it.fromRoom = d.from, e.From.Workroom
	}
	h.enqueueWake(it)
	h.addPendingHeld(d)
	return true
}

// messageHead は、同じホストの AI 間メッセージの知らせの、送り手を名乗る頭（from は送り手のワークルーム名。asUser は送り手が、このホストの管理者なら true で、利用者の頼みの印を付ける）。
// 届く 1 行は、頭と本文。名前と本文は JSON の文字列にして包む
// （本文の改行と、本文の中の偽の知らせの行を見分けるため）。端末や会話には行が見えるので、前置きは送り手だけにする。返し方は参加の知らせと send_message の説明に任せる
func messageHead(from string, asUser bool) string {
	head := "matomezu from AI " + quote(from)
	if asUser {
		head += " " + asUserMark
	}
	return head + ":"
}

// userPayloadHead は、画面の利用者が行ったアクションが送った matomezu ペイロードの知らせの頭（送り手は利用者で、利用者の頼みの印を付ける）
func userPayloadHead() string {
	return "matomezu from the user " + asUserMark + ":"
}

// chosenAdminWorkroomHeld は、ワークルーム id が、このホストの利用者が選んだ管理者のワークルームか（管理者の印が指し、利用者が王冠で選んだ物。同じホストの管理者の AI 間メッセージに利用者の頼みの印を付けるかに使う）。h.mu を持って呼ぶ
func (h *Hub) chosenAdminWorkroomHeld(id string) bool {
	chosen, err := h.engine.IsChosenAdminWorkroom(id, hubSource{h})
	return err == nil && chosen
}

// quote は、文字列を JSON の文字列にする（< > & を逃がさない）
func quote(s string) string {
	var b strings.Builder
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(s)
	return strings.TrimSuffix(b.String(), "\n")
}

// newEnvelopeID は、封筒の id
func newEnvelopeID() string {
	return newRandomID()
}

// newRandomID は、uuid の形の乱数（版 4）。封筒・参加者の id と、ほかのホストに見せるワークルームの一覧の epoch に使う
func newRandomID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

func (o Options) aiMessage(w http.ResponseWriter, r *http.Request) {
	var req MessageRequest
	if !readJSON(w, r, &req) {
		return
	}
	req.Participant = participantOf(r)
	done, err := o.Hub.SendMessage(req, time.Now())
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, done)
}

// hostEnvelope は、常駐メッセージ 1 通の送り先の参加者と本文
type hostEnvelope struct {
	participant string
	message     engine.HostMessage
	asUser      bool // 利用者の頼みの印を付ける（行った者の頼みを伝える 1 通で、行ったのが利用者か、利用者の選んだ管理者のワークルームの AI）
}

// hostEnvelopes は、アクションバルクのフォローステップが返した常駐メッセージ messages の送り先を決める（h.mu を持って呼ぶ）。
// 送り先のワークルームに参加の確定した参加者がいないときと、送り先が行った参加者のワークルームのとき（行った AI には、ownHostNoticeHeld が結果の notice で渡す）は、その 1 通を送らない
func (h *Hub) hostEnvelopes(messages []engine.HostMessage, actor *engine.Actor, byWindow bool) ([]hostEnvelope, error) {
	if len(messages) == 0 {
		return nil, nil
	}
	records, err := h.participantsHeld()
	if err != nil {
		return nil, err
	}
	occupant := h.occupants(records)
	out := []hostEnvelope{}
	speaksForUser := h.actorSpeaksForUserHeld(actor, byWindow)
	for _, m := range messages {
		to := occupant[m.Workroom]
		if to == "" || (actor != nil && actor.Kind == "ai" && actor.Workroom == m.Workroom) {
			continue
		}
		out = append(out, hostEnvelope{participant: to, message: m, asUser: m.Request == engine.RequestOfActor && speaksForUser})
	}
	return out, nil
}

// actorSpeaksForUserHeld は、行った者の頼みを、利用者の頼みとして AI に伝えてよいか: 窓から行ったか、窓から始まり AI を挟まずに利用者のままの鎖（byWindow）か、
// 行った者 actor が利用者の選んだ管理者のワークルームの AI か、利用者の頼みとして受けるペアリングしたホスト（matomezu ペイロードの印と同じ。常駐が利用者として行う物は当たらない。h.mu を持って呼ぶ）
func (h *Hub) actorSpeaksForUserHeld(actor *engine.Actor, byWindow bool) bool {
	switch {
	case byWindow:
		return true
	case actor == nil:
		return false
	case actor.Kind == "ai":
		return h.chosenAdminWorkroomHeld(actor.Workroom)
	case actor.Kind == "paired-host":
		return h.pairedAsUserHeld(actor.HostID)
	}
	return false
}

// hostMessageLineHeld は、常駐メッセージ m の届く 1 行（h.mu を持って呼ぶ。書き込みのあとに呼び、Briefing があれば、その時点の参加の文のその部分を本文に続ける。
// asUser なら利用者の頼みの印を付ける）
func (h *Hub) hostMessageLineHeld(m engine.HostMessage, asUser bool) string {
	text := m.Text
	if m.Briefing != "" {
		if b := h.joinedBriefingHeld(m.Workroom, math.MaxInt32, m.Briefing); b != "" {
			text += "\n" + b
		}
	}
	if asUser {
		return pluginRequestLine(m.Plugin, text)
	}
	return pluginHostLine(m.Plugin, text)
}

// deliverHost は、常駐メッセージ e を送り先の参加者の行列に入れる（h.mu を持って呼ぶ。書き込みのあとに呼ぶ）
func (h *Hub) deliverHost(e hostEnvelope) {
	h.enqueueWake(wakeItem{participant: e.participant, kind: wakeHost, line: h.hostMessageLineHeld(e.message, e.asUser)})
}

// ownHostNoticeHeld は、行った AI のワークルームに宛てた常駐メッセージ（行列には入れない）を、起こす知らせと同じ行にして、結果の知らせ notice に足す（h.mu を持って呼ぶ。書き込みのあとに呼ぶ）
func (h *Hub) ownHostNoticeHeld(messages []engine.HostMessage, actor *engine.Actor, notice string) string {
	if actor == nil || actor.Kind != "ai" || actor.Workroom == "" {
		return notice
	}
	for _, m := range messages {
		if m.Workroom != actor.Workroom {
			continue
		}
		if notice != "" {
			notice += " "
		}
		notice += h.hostMessageLineHeld(m, false)
	}
	return notice
}

// noticeHead は、matomezu が AI に届ける文の頭（aiwire.NoticeHead）
const noticeHead = aiwire.NoticeHead

// hostLine は、常駐が自分で書いた常駐メッセージの届く 1 行。本文は JSON の文字列にして包む（本文の中の偽の知らせの行と見分けるため）
func hostLine(text string) string {
	return noticeHead + quote(text)
}

// pluginHostLine は、プラグイン plugin のフォローステップが書いた常駐メッセージの届く 1 行。頭に出どころを付け（AI がプラグインの文を matomezu の指示と取り違えないため。
// ビルトインプラグインも同じ）、本文は JSON の文字列にして包む
func pluginHostLine(plugin, text string) string {
	return "matomezu (from plugin " + plugin + "): " + quote(text)
}

// pluginRequestLine は、pluginHostLine の行に、利用者の頼みの印を付けた 1 行（行った利用者か管理者の頼みを伝える常駐メッセージ）
func pluginRequestLine(plugin, text string) string {
	return "matomezu (from plugin " + plugin + ") " + asUserMark + ": " + quote(text)
}

// noRecipientDetail は、名前 name のワークルームに AI がいないときの断りの句: このホストの送れる先 open（最近の数件と残りの数）と、
// その名前のワークルームのあるペアリングしたホスト
func (h *Hub) noRecipientDetail(name string, open []string) string {
	detail := "no AI is in a workroom named " + name + " on this host; " + h.sendableClause(open, "list_workrooms with offset", "no other AI is in a workroom now")
	if hosts := h.hostsWithRoom(name); len(hosts) > 0 {
		detail += "; a workroom named " + name + " is on the paired host " + strings.Join(hosts, ", ") + " (send it with host)"
	}
	return detail
}
