package server

// AI 間メッセージ: 参加が確定した AI が、ほかのワークルームの参加者へ、利用者を介さずに送る文。郵便とは別物で、ブックもレコードも変えない。
// MCP の send_message はアクションを通さずに送り、レコードが対象のアクションの run が返す matomezu ペイロードのうち、AI が送り手の物も AI 間メッセージになる（送り手は行った参加者。アクションバルクが通ったときだけ送る。payloadDeliveries。利用者が送り手の物は AI 間メッセージでなく、同じ封筒で送り先に届ける）。
// 常駐は封筒（Envelope）を送り先の参加者の、起こす知らせのキューに入れ、受け取られるまで持つ（watch.go）。送り先は送り先のホストが受けた時点の参加者で、その参加者が受け入れ済みでなくなったら捨てる（引き継いだ参加者には渡さない）。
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

// Envelope は封筒: matomezu ペイロードか AI 間メッセージ 1 通を運ぶ形。ほかのホストへは、リプライ（InReplyTo）とキャンセルの知らせ（Cancel）も運ぶ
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
	// Receiver は、レシーバー宛ての封筒の送り先のレシーバー（To.Workroom は空）で、Args はその引数。リプライの封筒（InReplyTo）も Args にリプライの引数を持つ
	Receiver *engine.ReceiverDestination `json:"receiver,omitempty"`
	Args     json.RawMessage             `json:"args,omitempty"`
	// Plugin は、その 1 通を返したアクションのプラグイン（受けるレシーバーの Received.plugin）
	Plugin string `json:"plugin,omitempty"`
	// Hops と Spent は、レシーバーの鎖の段数と、鎖の元の頼みから送るまでに行うと決めたレシーバーの数（受けたホストが引き継ぐ）
	Hops  int `json:"hops,omitempty"`
	Spent int `json:"spent,omitempty"`
	// Reply は、受けた AI がこの 1 通にリプライできるか（リプライを受けるレシーバーは送り手のホストが覚える）
	Reply bool `json:"reply,omitempty"`
	// InReplyTo は、リプライの封筒だけが持つ: リプライした元の封筒の id
	InReplyTo string `json:"inReplyTo,omitempty"`
	// Undelivered は、承認待ちのまま終わったら（キャンセル・上限で捨てる・送り先の参加者が抜ける）か、受け取られる前に捨てたら、キャンセルの知らせの封筒で送り手のホストへ知らせてほしいか
	Undelivered bool `json:"undelivered,omitempty"`
	// Dropped は、キャンセルの知らせの封筒だけが持つ: 承認待ちのまま終わったのでなく、受け取られる前に捨てた訳（dropLeft・dropOverflow）。
	// 無ければ承認待ちのまま終わった物として読む（これを持たない版のホストからの封筒も）
	Dropped string `json:"dropped,omitempty"`
	// Assets は、レシーバー宛ての封筒が添えるアセットの id。受けたホストは、レシーバーを行う前に、送ったホストへ取りに行く（peer_asset.go）
	Assets []string `json:"assets,omitempty"`
	// CarryFile は、レシーバー宛ての封筒が添える運搬ファイルの id。受けたホストは、レシーバーを行う前に、中の物が指すアセットごと送ったホストへ取りに行く（peer_carry_file.go）
	CarryFile string `json:"carryFile,omitempty"`
}

// MessageRequest は AI 間メッセージを送る頼み。Participant は呼び出しに付いていた参加の id
type MessageRequest struct {
	To   string `json:"to"`
	Host string `json:"host"` // 送り先のホストエイリアス（ペアリングしたホスト。空なら自分のホスト）
	Text string `json:"text"`
	// ReplyTo は、リプライなら、返す元の封筒の id（To・Host・Text は使わず、Args をその 1 通のリプライを受けるレシーバーの引数にする。receiver.go）
	ReplyTo     string          `json:"replyTo,omitempty"`
	Args        json.RawMessage `json:"args,omitempty"`
	Participant string          `json:"-"`
}

// MessageSent は送った結果。断ったら OK は false で、Reason と Detail に理由
type MessageSent struct {
	OK       bool   `json:"ok"`
	Queued   bool   `json:"queued,omitempty"`
	Delivers string `json:"delivers,omitempty"` // 受けたとき: aiwire.DeliversNow・aiwire.DeliversNextCall・aiwire.DeliversUserApproval・aiwire.DeliversUnknown
	// AwaitsUser は、受けたホストの利用者の承認を待つ（ホストどうしの答えだけが持つ。送り手のホストが Delivers の aiwire.DeliversUserApproval に直す。
	// この項目を知らない版の送り手は、いつ渡るか分からないと読む）
	AwaitsUser bool `json:"awaitsUser,omitempty"`
	// Alive は、受けたときに、送り先の AI が生きていたか（roomAlive・roomLapsed。ほかのホストが答えなければ roomUnknown。list_workrooms の alive と同じ）
	Alive  string `json:"alive,omitempty"`
	Reason string `json:"reason,omitempty"`
	Detail string `json:"detail,omitempty"`
	// Screen は、受けたホストが窓が無いので断ったとき（no-window）の、そのホストの画面の URL（そのマシンの上の物。ホストどうしの答えだけが持つ。
	// 送り手のホストは、持っている間の答えと画面に出す。この項目を知らない版の受け手は書かない）
	Screen string `json:"screen,omitempty"`
	// Result は、リプライを受けたレシーバーの結果（リプライのときだけ）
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
		return MessageSent{Reason: reasonUnknownRecipient, Detail: h.noRecipientDetail(req.To, held.open)}, nil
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
	// reply は、リプライを受けるレシーバー（このホストのアクションが返した、replyReceiver を書いた matomezu ペイロードだけ。封筒には載せず、ほかのホストへはリプライを待つかだけを運ぶ。receiver.go）
	reply  *engine.ReceiverDestination
	plugin string // その 1 通を返したアクションのプラグイン（リプライを受けるレシーバーの Received.plugin）
	limit  int    // ほかのホストから届いた物の、AI ラリーの上限（送り手のホストの rallyLimit）
	// toHost は、ほかのホストへ運ぶ 1 通の、送り先のホスト id（host はそのホストエイリアス）。failed は、運べなかったか、このホストの中で受け取られる前に捨てたときに行う届かなかった結果の先（peer_payload.go）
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

// deliver は、封筒 d.envelope を送り先の参加者 d.to のキューに入れる（利用者の承認が要る物は、承認待ちに入れるだけ。pending_message.go）。同じ id の封筒は二度入れない。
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
		h.enqueueWake(wakeItem{participant: d.to, kind: wakeMessage, line: head + " " + body, head: head, body: body, asUser: true, envelope: e.ID, toRoom: e.To.Workroom, gist: gistOf(e.Text), pinned: d.pinned, failed: d.failed})
		return true
	}
	if !d.unrallied && !h.rallyPasses(d) {
		return false
	}
	if d.peer != "" && d.asUser && e.Sender == "user" {
		// ほかのホストの利用者が送り手の物も、届いたら送り先の AI ラリーの数を 0 に戻す（利用者が手を入れたとみなす）
		h.rallyResetHeld(d.to)
	}
	h.markSeenHeld(e.ID)
	switch {
	case needsApproval(d):
		h.addPendingHeld(pendingOf(d))
		return true
	case d.peer != "":
		h.enqueuePeerMessage(pendingOf(d), true)
		return true
	}
	head := messageHead(e.From.Workroom, d.asUser)
	body := h.replyBody(d)
	it := wakeItem{participant: d.to, kind: wakeMessage, line: head + " " + body, head: head, body: body, asUser: d.asUser,
		envelope: e.ID, toRoom: e.To.Workroom, gist: gistOf(e.Text), pinned: d.pinned, failed: d.failed}
	if e.Sender == "ai" {
		it.from, it.fromRoom = d.from, e.From.Workroom
		h.withMessageInstructions(&it)
	}
	h.enqueueWake(it)
	return true
}

// messageHead は、同じホストの AI 間メッセージの知らせの、送り手を名乗る頭（from は送り手のワークルーム名。asUser は送り手が、このホストの管理者なら true で、利用者の頼みの印を付ける）。
// 届く 1 行は、頭と本文。名前と本文は JSON の文字列にして包む
// （本文の改行と、本文の中の偽の知らせの行を見分けるため）。端末や会話には行が見えるので、前置きは送り手だけにする。返し方は参加の知らせと send_message の説明に任せる
func messageHead(from string, asUser bool) string {
	head := "matomezu from AI " + quote(from)
	if asUser {
		head += " " + aiwire.AsUserMark
	}
	return head + ":"
}

// userPayloadHead は、画面の利用者が行ったアクションが送った matomezu ペイロードの知らせの頭（送り手は利用者で、利用者の頼みの印を付ける）
func userPayloadHead() string {
	return "matomezu from the user " + aiwire.AsUserMark + ":"
}

// chosenAdminWorkroomHeld は、ワークルーム id が、このホストの利用者が選んだ管理者のワークルームか（管理者の印が指し、利用者が王冠で選んだ物。同じホストの管理者の AI 間メッセージに利用者の頼みの印を付けるかに使う）。h.mu を持って呼ぶ
func (h *Hub) chosenAdminWorkroomHeld(id string) bool {
	chosen, err := h.engine.IsChosenAdminWorkroom(id, hubSource{h})
	return err == nil && chosen
}

// quote は、文字列を JSON の文字列にする（< > & を逃がさない。改行と見うる字は U+0085 も逃がす。ほかは encoding/json が逃がす）
func quote(s string) string {
	var b strings.Builder
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(s)
	return strings.ReplaceAll(strings.TrimSuffix(b.String(), "\n"), "\u0085", `\u0085`)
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

// noRecipientDetail は、名前 name のワークルームに AI がいないときの断りの句: このホストの送れる先 open（最近の数件と残りの数）と、
// その名前のワークルームのあるペアリングしたホスト
func (h *Hub) noRecipientDetail(name string, open []string) string {
	detail := "no AI is in a workroom named " + name + " on this host; " + h.sendableClause(open, "list_workrooms with offset", "no other AI is in a workroom now")
	if hosts := h.hostsWithRoom(name); len(hosts) > 0 {
		detail += "; a workroom named " + name + " is on the paired host " + strings.Join(hosts, ", ") + " (send it with host)"
	}
	return detail
}
