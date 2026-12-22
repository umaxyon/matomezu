package server

// アクションが返す matomezu ペイロードを、送り先の参加者への封筒にする（ワークルーム宛て・レシーバー宛て・届けられない物の扱い）。AI 間メッセージの決まりは message.go

import (
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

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

// payloadDeliveries は、アクションバルクが返した matomezu ペイロード payloads を、アクター（AI なら参加者 participant）から送る封筒と、あとで行うレシーバー宛ての 1 通にする（h.mu を持って呼ぶ）。
// 行ったのが、画面の利用者（sc.byWindow）でも、参加の確定した AI でもなければ、バルクを断る答えを返す（常駐が利用者として行うアクションは送れない）。
// ワークルーム宛てで、参加の確定したほかの参加者がいない（レシーバーの run が返した物は、行った AI 自身でもよい。Participant を書いたなら、その参加者でない）とき、AI ラリーの上限を超えるとき、
// レシーバー宛てで段数の上限か、1 つの頼みから広がるレシーバーの数の上限（receivesMax）を超えるとき、NoRecipient が skip・report のその 1 通は送らず（report なら、アクターへの知らせの行を返す）、ほかはバルクを断る答えを返す（AI ラリーなら送り先には止めた事を知らせる。rally.go）。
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
	var unsentLines []string  // noRecipient が report で送らなかった 1 通ごとの、アクターへの知らせ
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
		r := pendingReceive{toHost: m.To.HostID, envelope: m.ID, participant: participant, pairedHost: fromHost.id(), from: sender, hops: hops, fromWindow: fromUser, spent: sc.spent,
			undelivered: m.Undelivered, plugin: m.Plugin}
		// 届けられないとき（why の Detail はバルクを断る言い添えの無い物）: undelivered を書いた 1 通は、バルクを止めずに、あとで届かなかった結果の先を行う。
		// skip は送らない。report は送らずに知らせの行を返す。ほかはバルクを断る（Detail に言い添える）
		unsent := func(why Performed) *Performed {
			switch {
			case m.Undelivered != nil:
				f := r
				f.failed = &why
				receives = append(receives, f)
			case m.NoRecipient == "skip":
			case m.NoRecipient == "report":
				unsentLines = append(unsentLines, unsentText(m, why))
			default:
				why.Detail += nothingChanged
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
			if refused := unsent(Performed{OK: false, Reason: reasonNoRecipient, Detail: "no other AI has joined the workroom " + m.To.Workroom + " now, so the payload to it cannot be sent"}); refused != nil {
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
		if m.Undelivered != nil {
			d.failed = &r
		}
		if fromHost != nil {
			// そのホストから届いた物と同じに届ける（そのホストの利用者からの物は AI ラリーに数えない）
			d.peer, d.host, d.limit, d.asUser, d.unrallied = fromHost.hostID, fromHost.label, fromHost.limit, fromHost.asUser, sender.Kind == "user"
			d.envelope.From = WorkroomAddress{Host: fromHost.hostID, Workroom: sender.Workroom}
		}
		if !fromUser && !d.unrallied && h.rallyOver(d, ahead[to]) {
			h.rallyStop(d)
			_, limit := rallyOf(d)
			if refused := unsent(Performed{OK: false, Reason: reasonRallyLimit, Detail: rallyStoppedDetail(m.To.Workroom, limit)}); refused != nil {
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

// nothingChanged は、matomezu ペイロードを送れずにバルクを断るときの、説明の言い添え
const nothingChanged = "; nothing was changed"

// unsentText は、noRecipient が report の 1 通 m を送らなかった（理由 why）ことを、アクターに知らせる文
func unsentText(m engine.Payload, why Performed) string {
	to := "the workroom " + m.To.Workroom
	if m.To.Receiver != "" {
		to = "the receiver " + m.To.Receiver
	}
	text := "the payload to " + to + " was not sent (" + why.Reason
	if why.Detail != "" {
		text += ": " + why.Detail
	}
	return text + ")"
}
