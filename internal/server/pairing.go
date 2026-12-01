package server

// ペアリングとペアリングしたホストの様子（ホストどうしの入口が開いているあいだ）。手順は peer/pairing.go。
//
// 受ける側（B）: ペアリングの頼みの口（Unpinned）が commit を受けたら乱数を返し、reveal を受けたら、ペアリングの頼みを載せる役のアクションを利用者として行い、
// 利用者の答えまで答えを返さずに待つ。A がつなぎを閉じた（やめた）・時間切れなら、頼みを消す役のアクションで消す。利用者が受け入れたかは、頼みが消えたあとに
// そのホスト id のペアリングしたホストが在るかで決める（在れば受け入れ、無ければ断り）。受け入れの答えを A に書けなければ、載せたペアリングしたホストをすぐ消す。
// 頼む側（A）: 窓の頼みで 1 つだけ頼み、その様子（接続確認コード・答え）を窓に知らせる。受け入れの答えが届いたら、ペアリングしたホストを載せる役のアクションを行う。
// ペアリングしたホスト: 利用者がペアリングを解いたら（常駐が消したのでなく）、相手の Pinned の口に知らせる。相手が「ペアリングしていない」と答えたら、自分の側も消す。
// つながっているか・最後につながった時刻・待ち受けアドレス・相手の今の名前は、常駐だけが持つ（mDNS で見えたときと、窓が確かめを頼んだときに、相手の口で確かめる）

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/peer"
)

const (
	pairingCommitTTL   = 30 * time.Second // commit から reveal までの上限
	pairingMaxWaiting  = 3                // 受け入れ待ちと commit 済みの頼みの、全体の上限
	pairingMaxPerAddr  = 2                // 同じ番地からの上限
	peerAskTimeout     = 5 * time.Second  // 相手の口に頼むときの上限（ペアリングの答えを待つときを除く）
	pairingAnswerSlack = 15 * time.Second // A が B の上限より長く待つ分
)

type pairedHostRecord struct {
	ID              string `json:"id"`
	HostID          string `json:"hostId"`
	Name            string `json:"name"`     // 相手が最後に名乗ったホスト名（noteConnected が書き直す）
	UserName        string `json:"userName"` // 相手が最後に名乗った利用者名
	Addr            string `json:"addr"`
	LastConnectedAt string `json:"lastConnectedAt"` // 最後に確かめてつながっていた時刻（noteConnected が書き直す）
	Requests        string `json:"requests"`        // そのホストの AI からの AI 間メッセージを、利用者の頼みとして受けるか（requestsAskUser・requestsAsUser）
	Listed          string `json:"listed"`          // AI 用ホストリストにそのホストを載せるか（hostListed・hostHidden）
	RallyLimit      int    `json:"rallyLimit"`      // そのホストから届く AI ラリーの上限（向きごとの数。web/src/plugins/network/pairing.ts の PAIRED_HOST_RALLY_LIMIT。rally.go）
	// ReceiverPayloads は、そのホストから届いたレシーバー宛ての 1 通を受けるか（receiverPayloadsAccepted なら受ける。ほかは受けない）
	ReceiverPayloads string `json:"receiverPayloads"`
	Avatar           string `json:"avatar,omitempty"` // 相手のアバターのアセットの id（無ければ空。noteConnected が書き直す）
}

// ペアリングしたホストの receiverPayloads の、受ける値（core/def/subject.ts の PAIRED_HOST_RECEIVER_PAYLOADS）
const receiverPayloadsAccepted = "accepted"

// ペアリングしたホストの requests の値（core/def/subject.ts の PAIRED_HOST_REQUESTS）
const (
	requestsAskUser = "ask-user" // 受け取った AI が、実行してよいか利用者に聞く（既定）
	requestsAsUser  = "as-user"  // 利用者の頼みとして受ける（届く行に印を付ける）
)

// ペアリングしたホストの listed の値（core/def/subject.ts の PAIRED_HOST_LISTED）
const (
	hostListed = "listed" // AI 用ホストリストに載せる（既定）
	hostHidden = "hidden" // AI 用ホストリストに載せない（名前で引く・そのホストを読む・送れないときの断りでは見つかる）
)

type pairingRequestRecord struct {
	ID     string `json:"id"`
	HostID string `json:"hostId"`
}

// incomingPairing は、B に届いた頼み（TLS で見た A のホスト id ごと）
type incomingPairing struct {
	commit  peer.PairingCommit
	nonce   string // B の乱数
	ip      string
	at      time.Time
	request string                   // 載せたペアリングの頼みの id（reveal のあと。載せているあいだは requestPutting）
	decided chan peer.PairingOutcome // 利用者が答えたら 1 つ入る
}

// requestPutting は、reveal を受けて頼みをレコードに載せているあいだの incomingPairing.request
const requestPutting = "putting"

// HostPairing は、A が頼んでいるペアリングの様子（窓に見せる）
type HostPairing struct {
	Phase    string `json:"phase"` // asking・waiting・accepted・declined・timed-out・unreachable・refused・key-mismatch
	Addr     string `json:"addr"`
	HostID   string `json:"hostId,omitempty"`
	Name     string `json:"name,omitempty"`
	UserName string `json:"userName,omitempty"`
	Label    string `json:"label,omitempty"` // 出す名前（hostLabel。相手が名乗ってから）
	Code     string `json:"code,omitempty"`
	Reason   string `json:"reason,omitempty"` // refused の理由（peer.PairingRefusal）
}

// PeerLive は、ペアリングしたホストの、常駐だけが持つ様子
type PeerLive struct {
	HostID      string    `json:"hostId"`
	Label       string    `json:"label"`     // ホストエイリアス（labelsLocked。届く行・send_message の host・画面の詳しい所に同じ物を使う）
	UserLabel   string    `json:"userLabel"` // 参加者リストの行に出す名前（userLabelsLocked。画面だけ）
	State       PeerState `json:"state"`
	Addr        string    `json:"addr,omitempty"`        // 待ち受けアドレス（番地:ポート）
	ReverseOnly bool      `json:"reverseOnly,omitempty"` // 相手が張ったリバース接続でだけつながっている（相手の待ち受けアドレスへは届かない）
	Name        string    `json:"name,omitempty"`        // 相手の今のホスト名
	UserName    string    `json:"userName,omitempty"`
	Avatar      string    `json:"avatar,omitempty"`    // 相手のアバターのアセットの id（ペアリングしたホストのレコードの物を HostPeers が入れる）
	Workrooms   []RoomRow `json:"workrooms,omitempty"` // 相手のワークルームの一覧の写し（つながっていて、写しのあるときだけ）
	// 相手が、このホストからのプラグインメッセージを許可しているかと、相手の有効のプラグインの id と版（つながっていて、写しのあるときだけ。無ければ分からない）
	AcceptsPluginMessages *bool            `json:"acceptsPluginMessages,omitempty"`
	EnabledPlugins        *[]EnabledPlugin `json:"enabledPlugins,omitempty"` // 両方あるか、両方無いか
	HeldMessages          []HeldRow        `json:"heldMessages,omitempty"`   // そのホストへの未配達のメッセージ（送った順。held_message.go）
}

// newPeerLive は、まだつながっていない、ペアリングしたホスト id の様子
func newPeerLive(id string) *PeerLive { return &PeerLive{HostID: id, State: PeerUnreachable} }

// PeerState は、ペアリングしたホストとのつながりの様子（確かめた時点の物）
type PeerState string

const (
	PeerConnected   PeerState = "connected"
	PeerUnreachable PeerState = "unreachable"  // つながらない（まだ確かめていないときも）
	PeerKeyMismatch PeerState = "key-mismatch" // 覚えた鍵と合わない相手が答えた
	PeerUpdateThis  PeerState = "update-this"  // 常駐間通信プロトコルの版が合わず、相手のほうが新しい（このホストを更新すれば合う）
	PeerUpdateThat  PeerState = "update-that"  // 常駐間通信プロトコルの版が合わず、相手のほうが古い（相手のホストを更新すれば合う）
)

// protocolState は、常駐間通信プロトコルの版の合わない相手の様子（どちらを更新すれば合うか）
func protocolState(pm peer.ProtocolMismatchError) PeerState {
	if pm.TheirsNewer() {
		return PeerUpdateThis
	}
	return PeerUpdateThat
}

// FoundHost は、mDNS で見つけた、ペアリングしていないホスト（申告のまま）
type FoundHost struct {
	HostID   string `json:"hostId"`
	Name     string `json:"name"`
	UserName string `json:"userName"`
	Label    string `json:"label"` // 出す名前（hostLabel。ホスト名を名乗っていなければ空）
	Addr     string `json:"addr"`  // 番地:ポート
}

// PairingRequestLabel は、受け付け中のペアリングの頼み 1 つに出す名前（頼みのレコードには組んだ名前を書かない）
type PairingRequestLabel struct {
	Request string `json:"request"` // ペアリングの頼みのレコードの id
	Label   string `json:"label"`   // hostLabel
}

// HostPeers は、ほかのホストの様子（窓に host-peers で知らせる）
type HostPeers struct {
	Paired   []PeerLive            `json:"paired"`
	Found    []FoundHost           `json:"found"`
	Requests []PairingRequestLabel `json:"requests"`
	Pairing  *HostPairing          `json:"pairing,omitempty"`
}

type peerState struct {
	mu       sync.Mutex // h.mu を持ったまま取らない（常駐の鍵を放してから写しを読む）
	incoming map[string]*incomingPairing
	outgoing *HostPairing
	moved    chan struct{} // outgoing を替えるか変えるたびに閉じて作り直す（pairedHostOrWait が待つ）
	cancel   context.CancelFunc
	live     map[string]*PeerLive
	known    map[string]pairedHostRecord // ペアリングしたホスト（ホスト id ごと。kickPeers が引き直す）
	dropping map[string]bool             // 常駐が消しているペアリングしたホスト（相手に知らせない）
	beacon   hostBeacon
	kick     chan struct{}
	// リバース接続（peer_reverse.go）
	reverseIn  map[string]*http.Client // ペアリングしたホスト id → 相手が張って、こちらが預かった接続の上で頼むクライアント
	reverseOut map[string]*reverseDial // ペアリングしたホスト id → こちらが相手へ張り続ける物
	reverseGen int                     // 入口を閉じるたびに 1 つ進める（閉じる前に受け始めたリバース接続を、閉じたあとで預からない）
	// ワークルームの一覧（peer_rooms.go）
	rooms      localRooms           // 自分の一覧
	copies     map[string]*peerCopy // ペアリングしたホスト id → 相手の写し（つながりが切れたら捨てる）
	fetching   map[string]int       // 取り直しの鍵（fetchOnce）→ 取り直しの様子
	roomsKick  chan struct{}
	lapseTimer *time.Timer // 自分の一覧の作り直しの予約（参加の有効時間が過ぎる時点。peer_rooms.go の scheduleLapseLocked）
	roomSeq    uint64      // 一覧の行の様子が変わった順の通し番号（自分の一覧と写しで共に使う。このホストの中だけの物）
	// hello の確かめ（peers.go の checkPeer）。同じ相手への確かめが重なっても、後に頼んだ物の答えだけを映す
	helloAsked map[string]uint64 // ペアリングしたホスト id → 最後に頼んだ確かめの番号
	helloShown map[string]uint64 // ペアリングしたホスト id → 様子とレコードに映した答えの一番新しい番号
	noteMu     sync.Mutex        // 聞いた物をレコードに書くのを 1 つずつにする（番号を見てから書き終えるまで持つ）
}

func newPeerState() *peerState {
	return &peerState{
		incoming: map[string]*incomingPairing{}, live: map[string]*PeerLive{}, known: map[string]pairedHostRecord{}, dropping: map[string]bool{}, kick: make(chan struct{}, 1), moved: make(chan struct{}),
		reverseIn: map[string]*http.Client{}, reverseOut: map[string]*reverseDial{},
		rooms:  localRooms{epoch: newEnvelopeID(), rows: map[string]roomEntry{}},
		copies: map[string]*peerCopy{}, fetching: map[string]int{}, roomsKick: make(chan struct{}, 1),
		helloAsked: map[string]uint64{}, helloShown: map[string]uint64{},
	}
}

// --- 記録を読む・役のアクションを行う ---

func (h *Hub) pairedHostRecords() []pairedHostRecord {
	h.mu.Lock()
	defer h.mu.Unlock()
	var out []pairedHostRecord
	for _, b := range h.recordsOfRole("paired-hosts") {
		var r pairedHostRecord
		if json.Unmarshal(b, &r) == nil {
			out = append(out, r)
		}
	}
	return out
}

func (h *Hub) pairingRequestRecords() []pairingRequestRecord {
	h.mu.Lock()
	defer h.mu.Unlock()
	var out []pairingRequestRecord
	for _, b := range h.recordsOfRole("pairing-requests") {
		var r pairingRequestRecord
		if json.Unmarshal(b, &r) == nil {
			out = append(out, r)
		}
	}
	return out
}

// isPairedHost は、hostID がペアリングしたホストか
func (h *Hub) isPairedHost(hostID string) bool {
	for _, r := range h.pairedHostRecords() {
		if r.HostID == hostID {
			return true
		}
	}
	return false
}

// pairedHostOrWait は、hostID がペアリングしたホストか（Pinned の包みが使う）。こちらが hostID に頼んだペアリングの答えを待っている間は、
// 答えを決めずに、その頼みが終わるか ctx が切れるまで待つ。相手は受け入れたときに先に記録を書いて答えるので、こちらが記録を書くまでに
// 相手から届いた頼みに「ペアリングしていない」と答えると、相手は記録を消してしまうため。
// askPairing は記録を書いてから様子を変えるので、様子を見てから記録を見る（様子が待っていなければ、書いた記録はもう見える）
func (h *Hub) pairedHostOrWait(ctx context.Context, hostID string) bool {
	if h.isPairedHost(hostID) {
		return true
	}
	for {
		e := h.entrance.Load()
		if e == nil {
			return false
		}
		ps := e.peers
		ps.mu.Lock()
		p, moved := ps.outgoing, ps.moved
		waiting := p != nil && p.Phase == "waiting" && p.HostID == hostID
		ps.mu.Unlock()
		if h.isPairedHost(hostID) {
			return true
		}
		if !waiting {
			return false
		}
		select {
		case <-moved:
		case <-ctx.Done():
			return false
		}
	}
}

// movedLocked は、outgoing を替えたか変えたことを、待っている pairedHostOrWait に知らせる（ps.mu を持って呼ぶ）
func (ps *peerState) movedLocked() {
	close(ps.moved)
	ps.moved = make(chan struct{})
}

// performHostRole は、役 pick のアクションを利用者として行う（名乗るアクションが無ければ断り）
func (h *Hub) performHostRole(pick func(engine.HostActions) string, args any, on string) (Performed, error) {
	ids, err := h.engine.HostActions()
	if err != nil {
		return Performed{}, err
	}
	action := pick(ids)
	if action == "" {
		return Performed{OK: false, Reason: "no-action", Detail: "no action names this role of runsBetweenHosts"}, nil
	}
	b, err := json.Marshal(args)
	if err != nil {
		return Performed{}, err
	}
	var target *engine.On
	if on != "" {
		target = &engine.On{Record: on}
	}
	return h.Perform(performOne(action, b, target))
}

func addPairingRequest(a engine.HostActions) string       { return a.AddPairingRequest }
func removePairingRequest(a engine.HostActions) string    { return a.RemovePairingRequest }
func addPairedHost(a engine.HostActions) string           { return a.AddPairedHost }
func removePairedHost(a engine.HostActions) string        { return a.RemovePairedHost }
func markPairedHostConnected(a engine.HostActions) string { return a.MarkPairedHostConnected }

// dropPairedHost は、ホスト hostID のペアリングしたホストを、常駐として消す（相手には知らせない）
func (h *Hub) dropPairedHost(ps *peerState, hostID, why string) {
	for _, r := range h.pairedHostRecords() {
		if r.HostID != hostID {
			continue
		}
		ps.mu.Lock()
		ps.dropping[hostID] = true
		ps.mu.Unlock()
		fmt.Fprintln(os.Stderr, "hosts: unpaired", hostID[:16], why)
		if done, err := h.performHostRole(removePairedHost, map[string]any{}, r.ID); err != nil || !done.OK {
			fmt.Fprintln(os.Stderr, "hosts: could not remove the paired host:", err, done.Detail)
		}
	}
}

// dropPairingRequest は、頼み id を消す（取り下げ・時間切れ・起動し直したとき）。もう無ければ何もしない
func (h *Hub) dropPairingRequest(id string) {
	for _, r := range h.pairingRequestRecords() {
		if r.ID == id {
			if done, err := h.performHostRole(removePairingRequest, map[string]any{}, id); err != nil || !done.OK {
				fmt.Fprintln(os.Stderr, "hosts: could not remove the pairing request:", err, done.Detail)
			}
		}
	}
}

// --- 変わりに応じる ---

// kickPeers は、ペアリングしたホストか頼みが変わったと知らせる（待たない。h.mu を持っていてもよい）
func (h *Hub) kickPeers() {
	e := h.entrance.Load()
	if e == nil {
		return
	}
	select {
	case e.peers.kick <- struct{}{}:
	default:
	}
}

// followPeers は、ペアリングしたホストと頼みの変わりに応じる: 答えを待っている頼みが消えたら答えを決め、利用者が解いたペアリングしたホストを相手に知らせる
func (h *Hub) followPeers(e *hostEntrance) {
	ps := e.peers
	// 答えを決めるのは、レコードを読む前に載せ終えていた頼みだけ（読んだあとに載った頼みは、読んだレコードに無くても消えていない）
	ps.mu.Lock()
	asked := map[*incomingPairing]string{}
	for _, in := range ps.incoming {
		if in.request != "" && in.request != requestPutting {
			asked[in] = in.request
		}
	}
	ps.mu.Unlock()
	requests := h.pairingRequestRecords()
	paired := h.pairedHostRecords()
	now := map[string]pairedHostRecord{}
	for _, r := range paired {
		now[r.HostID] = r
	}
	ps.mu.Lock()
	for from, in := range ps.incoming {
		id, ok := asked[in]
		if !ok || in.request != id || slices.ContainsFunc(requests, func(r pairingRequestRecord) bool { return r.ID == id }) {
			continue
		}
		outcome := peer.PairingDeclined
		if _, ok := now[from]; ok {
			outcome = peer.PairingAccepted
		}
		select {
		case in.decided <- outcome:
		default:
		}
	}
	// 知らせる先は、様子を忘れる前に決める（レコードに待ち受けアドレスが無ければ、つながったときに知った所しか無い）
	type tell struct {
		r    pairedHostRecord
		addr string
		in   *http.Client // 相手が張ったリバース接続（あれば、その上で知らせてから閉じる）
	}
	var told []tell
	var dropped []*http.Client // 相手に知らせずに消すホストが張っていたリバース接続（閉じる）
	for id, r := range ps.known {
		if _, still := now[id]; still {
			continue
		}
		if ps.dropping[id] {
			delete(ps.dropping, id)
			if in := ps.reverseIn[id]; in != nil {
				dropped = append(dropped, in)
			}
		} else {
			addr := r.Addr
			if l := ps.live[id]; l != nil && l.Addr != "" {
				addr = l.Addr
			}
			told = append(told, tell{r, addr, ps.reverseIn[id]})
		}
		delete(ps.reverseIn, id)
		delete(ps.live, id)
		delete(ps.copies, id)
		delete(ps.helloAsked, id)
		delete(ps.helloShown, id)
	}
	var accepting []string // プラグインメッセージの許可が変わったホスト（知らせるのは、新しい known を入れてから。相手が取り直して古い値を読まない）
	for id, r := range now {
		if was, ok := ps.known[id]; ok && was.ReceiverPayloads != r.ReceiverPayloads {
			accepting = append(accepting, id)
		}
	}
	ps.known = now
	ps.mu.Unlock()
	if len(accepting) > 0 {
		h.tellPluginsChanged(accepting)
	}
	known, asUser := ps.pairedAndAsUser()
	h.mu.Lock()
	h.followPeerLines(known, asUser)
	h.mu.Unlock()
	h.dropHeldMessagesIf(func(id string) bool { return !known[id] }, "this host is not paired with that host any more")
	h.followReverse(e)
	for _, in := range dropped {
		peer.CloseReverse(in)
	}
	for _, t := range told {
		go h.tellUnpaired(e, t.r, t.addr, t.in)
	}
	h.tellPeers()
}

// tellUnpaired は、利用者が解いたペアリングを相手に知らせる: 相手が張ったリバース接続 in があればその上で（知らせてから閉じる）、無ければ相手の待ち受けアドレス addr へ
// （届かなくても、こちらは消したまま。相手は次につないできたときに not-paired で知る）
func (h *Hub) tellUnpaired(e *hostEntrance, r pairedHostRecord, addr string, in *http.Client) {
	c, base := peerClient(e, r.HostID), "https://"+addr
	if in != nil {
		defer peer.CloseReverse(in)
		if peer.ReverseOpen(in) {
			c, base = in, reverseBase
		}
	}
	if base == "https://" {
		fmt.Fprintln(os.Stderr, "hosts: could not tell", r.HostID[:16], "it was unpaired: where it listens is not known")
		return
	}
	if !e.lan.Load() {
		fmt.Fprintln(os.Stderr, "hosts: did not tell", r.HostID[:16], "it was unpaired: not connecting to other hosts")
		return
	}
	resp, err := c.Post(base+"/peer/v1/unpair", "application/json", nil)
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not tell", r.HostID[:16], "it was unpaired:", err)
		return
	}
	resp.Body.Close()
}

// addrLocked は、ペアリングしたホスト r の待ち受けアドレス（つながったときに聞いた物。無ければ覚えた物）（ps.mu を持って呼ぶ）
func (ps *peerState) addrLocked(r pairedHostRecord) string {
	if l := ps.live[r.HostID]; l != nil && l.Addr != "" {
		return l.Addr
	}
	return r.Addr
}

// HostPeers は、今のほかのホストの様子
func (h *Hub) HostPeers() HostPeers {
	e := h.entrance.Load()
	if e == nil {
		return HostPeers{Paired: []PeerLive{}, Found: []FoundHost{}, Requests: []PairingRequestLabel{}}
	}
	held := h.heldRows()
	ps := e.peers
	ps.mu.Lock()
	defer ps.mu.Unlock()
	out := HostPeers{Paired: []PeerLive{}, Found: []FoundHost{}, Requests: []PairingRequestLabel{}}
	labels, userLabels := ps.labelsLocked(), ps.userLabelsLocked()
	for id := range ps.known {
		l := *newPeerLive(id)
		if x := ps.live[id]; x != nil {
			l = *x
		}
		l.Label, l.UserLabel, l.Avatar = labels[id], userLabels[id], ps.known[id].Avatar
		l.Workrooms, l.ReverseOnly, l.AcceptsPluginMessages, l.EnabledPlugins = nil, false, nil, nil
		l.HeldMessages = held[id]
		if l.State == PeerConnected {
			l.Workrooms, l.ReverseOnly = ps.roomsOfLocked(id), ps.reverseOnlyLocked(id)
			if p := ps.pluginsOfLocked(id); p != nil {
				accepts, enabled := p.accepts, slices.Clone(p.enabled)
				l.AcceptsPluginMessages, l.EnabledPlugins = &accepts, &enabled
			}
		}
		out.Paired = append(out.Paired, l)
	}
	slices.SortFunc(out.Paired, func(a, b PeerLive) int { return cmpString(a.HostID, b.HostID) })
	if ps.beacon != nil {
		for _, s := range ps.beacon.Found() {
			if _, paired := ps.known[s.HostID]; paired || s.Protocol != int(e.proto.Load()) {
				continue
			}
			out.Found = append(out.Found, FoundHost{
				HostID: s.HostID, Name: s.Name, UserName: s.UserName, Label: hostLabel(s.Name, s.UserName, s.HostID),
				Addr: net.JoinHostPort(s.Addr, strconv.Itoa(s.Port)),
			})
		}
	}
	for from, in := range ps.incoming {
		if in.request != "" && in.request != requestPutting {
			out.Requests = append(out.Requests, PairingRequestLabel{Request: in.request, Label: hostLabel(clipName(in.commit.Name), clipName(in.commit.UserName), from)})
		}
	}
	slices.SortFunc(out.Requests, func(a, b PairingRequestLabel) int { return cmpString(a.Request, b.Request) })
	if ps.outgoing != nil {
		p := *ps.outgoing
		p.Label = hostLabel(p.Name, p.UserName, p.HostID)
		out.Pairing = &p
	}
	return out
}

func cmpString(a, b string) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	}
	return 0
}

func (h *Hub) tellPeers() {
	p := h.HostPeers()
	h.mu.Lock()
	h.broadcast("host-peers", p)
	h.mu.Unlock()
}

// --- B: ペアリングの頼みの口 ---

func refusePairing(w http.ResponseWriter, status int, reason string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(peer.PairingRefusal{Reason: reason})
}

// pairing は、ペアリングの頼みの口（鍵を知らない相手も通す。TLS で見たホスト id で 2 回のやり取りを結ぶ）
func (h *Hub) pairing(w http.ResponseWriter, r *http.Request) {
	e := h.entrance.Load()
	from, _ := peer.RequestHost(r)
	body, err := io.ReadAll(io.LimitReader(r.Body, 4096))
	if e == nil || err != nil {
		refusePairing(w, http.StatusServiceUnavailable, "closed")
		return
	}
	var head struct {
		Step string `json:"step"`
	}
	_ = json.Unmarshal(body, &head)
	switch head.Step {
	case "commit":
		var c peer.PairingCommit
		if json.Unmarshal(body, &c) != nil {
			refusePairing(w, http.StatusBadRequest, "body")
			return
		}
		h.pairingCommit(w, r, e, from, c)
	case "reveal":
		var v peer.PairingReveal
		if json.Unmarshal(body, &v) != nil {
			refusePairing(w, http.StatusBadRequest, "body")
			return
		}
		h.pairingReveal(w, r, e, from, v)
	default:
		refusePairing(w, http.StatusBadRequest, "step")
	}
}

func remoteIP(r *http.Request) string {
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return ip
}

func (h *Hub) pairingCommit(w http.ResponseWriter, r *http.Request, e *hostEntrance, from string, c peer.PairingCommit) {
	self := h.HostStatus()
	switch {
	case from == self.HostID:
		refusePairing(w, http.StatusForbidden, "self")
		return
	case len(c.Commit) != 64 || c.Port <= 0 || c.Port > 65535 || len(c.Name) > 160 || len(c.UserName) > 160:
		refusePairing(w, http.StatusBadRequest, "body")
		return
	}
	ip := remoteIP(r)
	ps := e.peers
	ps.mu.Lock()
	now := time.Now()
	perAddr := 0
	for id, in := range ps.incoming {
		if in.request == "" && now.Sub(in.at) > pairingCommitTTL {
			delete(ps.incoming, id)
			continue
		}
		if in.ip == ip {
			perAddr++
		}
	}
	if old := ps.incoming[from]; old != nil && old.request != "" {
		ps.mu.Unlock()
		refusePairing(w, http.StatusConflict, "busy")
		return
	}
	if ps.incoming[from] == nil && (len(ps.incoming) >= pairingMaxWaiting || perAddr >= pairingMaxPerAddr) {
		ps.mu.Unlock()
		refusePairing(w, http.StatusTooManyRequests, "busy")
		return
	}
	nonce := peer.NewNonce()
	ps.incoming[from] = &incomingPairing{commit: c, nonce: nonce, ip: ip, at: now}
	ps.mu.Unlock()
	// 頼み直しは、相手が記録を失ったということ（相手は TLS の鍵で確かめている）。前のペアリングを消してから受ける
	h.dropPairedHost(ps, from, "because it asked to pair again")
	writeJSON(w, peer.PairingHello{HostID: self.HostID, Name: self.Name, UserName: h.userName(), Nonce: nonce})
}

func (h *Hub) pairingReveal(w http.ResponseWriter, r *http.Request, e *hostEntrance, from string, v peer.PairingReveal) {
	ps := e.peers
	ps.mu.Lock()
	in := ps.incoming[from]
	if in == nil || in.request != "" {
		ps.mu.Unlock()
		refusePairing(w, http.StatusConflict, "no-commit")
		return
	}
	if peer.CommitOf(v.Nonce) != in.commit.Commit {
		delete(ps.incoming, from)
		ps.mu.Unlock()
		refusePairing(w, http.StatusForbidden, "commit-mismatch")
		return
	}
	in.request = requestPutting
	in.decided = make(chan peer.PairingOutcome, 1)
	ps.mu.Unlock()
	self := h.HostStatus()
	code := peer.PairingCode(from, self.HostID, v.Nonce, in.nonce)
	done, err := h.performHostRole(addPairingRequest, map[string]any{
		"hostId": from, "name": clipName(in.commit.Name), "userName": clipName(in.commit.UserName),
		"addr": net.JoinHostPort(in.ip, strconv.Itoa(in.commit.Port)), "code": code,
	}, "")
	var put struct {
		Request string `json:"request"`
	}
	if err != nil || !done.OK || json.Unmarshal(done.Result, &put) != nil {
		ps.mu.Lock()
		delete(ps.incoming, from)
		ps.mu.Unlock()
		fmt.Fprintln(os.Stderr, "hosts: could not put the pairing request:", err, done.Detail)
		refusePairing(w, http.StatusConflict, "busy")
		return
	}
	ps.mu.Lock()
	in.request = put.Request
	ps.mu.Unlock()
	h.tellPeers() // 頼みに出す名前を窓に渡す
	h.kickPeers() // 載せるまでに利用者が答えていても拾う
	var outcome peer.PairingOutcome
	select {
	case outcome = <-in.decided:
	case <-r.Context().Done():
	case <-time.After(peer.PairingWait):
		outcome = peer.PairingTimedOut
	}
	ps.mu.Lock()
	delete(ps.incoming, from)
	ps.mu.Unlock()
	h.tellPeers()
	if outcome == "" || outcome == peer.PairingTimedOut {
		h.dropPairingRequest(put.Request)
		if outcome == "" {
			return
		}
	}
	w.Header().Set("Content-Type", "application/json")
	_, werr := w.Write(append(mustJSON(peer.PairingAnswer{Outcome: outcome}), '\n'))
	if werr == nil {
		if f, ok := w.(http.Flusher); ok {
			f.Flush()
		}
	}
	if outcome == peer.PairingAccepted && (werr != nil || r.Context().Err() != nil) {
		// 受け入れたのに A に答えられなかった: 片方にだけ載らないよう、すぐ消す
		h.dropPairedHost(ps, from, "because the answer did not reach it")
		return
	}
	if outcome == peer.PairingAccepted {
		// A は答えを受けた。頼みの来た番地と A の待っているポートを、つなぐ所として覚える（レコードの addr は利用者が入れた所だけ）
		h.sawPeer(ps, from, net.JoinHostPort(in.ip, strconv.Itoa(in.commit.Port)), in.commit.Name, in.commit.UserName)
	}
}

// sawPeer は、ペアリングしたホスト id が今つながったと記し（鍵で確かめた相手だけ）、待ち受けアドレス addr（空なら変えない）と名前を覚えて、窓に知らせる
func (h *Hub) sawPeer(ps *peerState, id, addr, name, userName string) {
	ps.mu.Lock()
	if _, known := ps.known[id]; !known {
		ps.mu.Unlock()
		return
	}
	l := ps.live[id]
	if l == nil {
		l = newPeerLive(id)
		ps.live[id] = l
	}
	l.State = PeerConnected
	if addr != "" {
		l.Addr = addr
	}
	if name != "" {
		l.Name, l.UserName = name, userName
	}
	ps.mu.Unlock()
	h.tellPeers()
	h.noteConnected(id, nil)
	if e := h.entrance.Load(); e != nil && e.peers == ps {
		go h.refetchRooms(e, id)
		go h.refetchPlugins(e, id)
	}
}

// 最後につながった時刻を書き直すのは、前の値からこれだけ過ぎたときだけ（確かめのたびにレコードを書かない）
const connectedStampEvery = time.Hour

// connectedStampDue は、最後につながった時刻 last を now に書き直す時か（connectedStampEvery より古いか、読めない値）
func connectedStampDue(last string, now time.Time) bool {
	at, err := time.Parse(time.RFC3339Nano, last)
	return err != nil || now.Sub(at) >= connectedStampEvery
}

// peerHeard は、ペアリングしたホストから hello で聞いた名前とアバター（アセットの id。無いか、まだ置き場に取れていなければ空）
type peerHeard struct {
	Name, UserName, Avatar string
}

// noteConnected は、ペアリングしたホスト id とつながったと確かめたとき: そのホストへの未配達のメッセージを送り直し、聞いた物 heard（nil なら聞いていない）がレコードと違うか、
// レコードの最後につながった時刻が connectedStampEvery より古ければ、レコードを書き直す（ps.mu を持たずに呼ぶ）
func (h *Hub) noteConnected(id string, heard *peerHeard) {
	go h.resendHeldMessages(id, true) // そのホストへの未配達のメッセージを送り直す（held_message.go）
	for _, r := range h.pairedHostRecords() {
		if r.HostID != id {
			continue
		}
		args := map[string]any{}
		if heard != nil {
			name, userName := clipName(heard.Name), clipName(heard.UserName)
			if name != r.Name || userName != r.UserName || heard.Avatar != r.Avatar {
				args = map[string]any{"name": name, "userName": userName, "avatar": heard.Avatar}
			}
		}
		if len(args) == 0 && !connectedStampDue(r.LastConnectedAt, time.Now()) {
			return
		}
		if done, err := h.performHostRole(markPairedHostConnected, args, r.ID); err != nil || !done.OK {
			fmt.Fprintln(os.Stderr, "hosts: could not write that the paired host is connected:", err, done.Detail)
		}
	}
}

func mustJSON(v any) []byte {
	b, _ := json.Marshal(v)
	return b
}

// clipName は、名乗った名前を、レコードに入る 40 字までに切る
func clipName(s string) string {
	r := []rune(s)
	if len(r) > 40 {
		r = r[:40]
	}
	return string(r)
}

func (h *Hub) userName() string {
	return h.hostSettings().UserName
}

// hostSettings は、ホストどうしのつなぎの利用者の設定（読めなければ空）
func (h *Hub) hostSettings() engine.HostSettings {
	settings, _ := h.Data()
	s, err := h.engine.HostSettingsOf(settings)
	if err != nil {
		return engine.HostSettings{}
	}
	return s
}

// --- A: ペアリングを頼む ---

// StartPairing は、addr（番地:ポート）のホストにペアリングを頼み始める（待たない。様子は host-peers で知らせる）。manual は、利用者が待ち受けアドレスを手で入れたか
func (h *Hub) StartPairing(addr string, manual bool) error {
	e := h.entrance.Load()
	if e == nil || !h.HostStatus().Open {
		return errors.New("the entrance for other hosts is not open")
	}
	if _, _, err := net.SplitHostPort(addr); err != nil {
		return fmt.Errorf("the address must be host:port: %w", err)
	}
	ps := e.peers
	ctx, cancel := context.WithCancel(context.Background())
	ps.mu.Lock()
	if ps.cancel != nil {
		ps.cancel()
	}
	ps.cancel = cancel
	ps.outgoing = &HostPairing{Phase: "asking", Addr: addr}
	ps.movedLocked()
	mine := ps.outgoing
	ps.mu.Unlock()
	h.tellPeers()
	go h.askPairing(ctx, e, mine, addr, manual)
	return nil
}

// EndPairing は、頼んでいるペアリングをやめる（つなぎを閉じるので、B は頼みを消す）。終わった様子も消す
func (h *Hub) EndPairing() {
	e := h.entrance.Load()
	if e == nil {
		return
	}
	ps := e.peers
	ps.mu.Lock()
	if ps.cancel != nil {
		ps.cancel()
		ps.cancel = nil
	}
	ps.outgoing = nil
	ps.movedLocked()
	ps.mu.Unlock()
	h.tellPeers()
}

// setPairing は、頼んでいる様子を変える（mine がまだ今の頼みのときだけ）
func (h *Hub) setPairing(e *hostEntrance, mine *HostPairing, change func(*HostPairing)) {
	ps := e.peers
	ps.mu.Lock()
	if ps.outgoing != mine {
		ps.mu.Unlock()
		return
	}
	change(mine)
	ps.movedLocked()
	ps.mu.Unlock()
	h.tellPeers()
}

func (h *Hub) askPairing(ctx context.Context, e *hostEntrance, mine *HostPairing, addr string, manual bool) {
	self := h.HostStatus()
	fail := func(phase, reason string) {
		h.setPairing(e, mine, func(p *HostPairing) { p.Phase, p.Reason = phase, reason })
	}
	nonce := peer.NewNonce()
	commit := peer.PairingCommit{Step: "commit", Name: self.Name, UserName: h.userName(), Port: self.Port, Commit: peer.CommitOf(nonce)}
	var hello peer.PairingHello
	first, err := postPeer(ctx, peer.Client(e.config.Identity, "", int(e.proto.Load()), peerAskTimeout), addr, commit, &hello)
	if ctx.Err() != nil {
		return
	}
	if errors.As(err, new(peer.ProtocolMismatchError)) {
		fail("refused", "protocol")
		return
	}
	if err != nil {
		fail("unreachable", "")
		return
	}
	if first.status != http.StatusOK {
		fail("refused", first.reason)
		return
	}
	other := first.hostID
	if other == self.HostID {
		fail("refused", "self")
		return
	}
	code := peer.PairingCode(self.HostID, other, nonce, hello.Nonce)
	h.setPairing(e, mine, func(p *HostPairing) {
		p.Phase, p.HostID, p.Name, p.UserName, p.Code = "waiting", other, clipName(hello.Name), clipName(hello.UserName), code
	})
	var answer peer.PairingAnswer
	second, err := postPeer(ctx, peer.Client(e.config.Identity, other, int(e.proto.Load()), peer.PairingWait+pairingAnswerSlack), addr, peer.PairingReveal{Step: "reveal", Nonce: nonce}, &answer)
	if ctx.Err() != nil {
		return
	}
	switch {
	case errors.Is(err, peer.ErrKeyMismatch):
		fail("key-mismatch", "")
		return
	case errors.As(err, new(peer.ProtocolMismatchError)):
		fail("refused", "protocol")
		return
	case err != nil:
		fail("unreachable", "")
		return
	case second.status != http.StatusOK:
		fail("refused", second.reason)
		return
	}
	if answer.Outcome != peer.PairingAccepted {
		fail(string(answer.Outcome), "")
		return
	}
	kept := ""
	if manual {
		kept = addr
	}
	done, err := h.performHostRole(addPairedHost, map[string]any{"hostId": other, "name": clipName(hello.Name), "userName": clipName(hello.UserName), "addr": kept}, "")
	if err != nil || !done.OK {
		fmt.Fprintln(os.Stderr, "hosts: could not put the paired host:", err, done.Detail)
		fail("refused", "")
		return
	}
	e.peers.mu.Lock()
	e.peers.live[other] = &PeerLive{HostID: other, State: PeerConnected, Addr: addr, Name: hello.Name, UserName: hello.UserName}
	e.peers.mu.Unlock()
	fail("accepted", "")
}

// peerReply は、相手の口の答え: TLS で見た相手のホスト id・状態の番号・断りの理由（200 でないとき）
type peerReply struct {
	hostID string
	status int
	reason string
}

// postPeer は、相手のペアリングの口に body を JSON で送り、200 なら答えを out に読む
func postPeer(ctx context.Context, c *http.Client, addr string, body, out any) (reply peerReply, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://"+addr+peer.PairingPath, bytes.NewReader(mustJSON(body)))
	if err != nil {
		return reply, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.Do(req)
	if err != nil {
		return reply, err
	}
	defer resp.Body.Close()
	if resp.TLS != nil && len(resp.TLS.PeerCertificates) > 0 {
		reply.hostID = peer.HostIDOf(resp.TLS.PeerCertificates[0])
	}
	reply.status = resp.StatusCode
	if resp.StatusCode != http.StatusOK {
		var refusal peer.PairingRefusal
		_ = json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&refusal)
		reply.reason = refusal.Reason
		return reply, nil
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(out); err != nil {
		return reply, err
	}
	// 終わりまで読んでから閉じる。B は答えを書いたあと、A が受けたか（つなぎが切れていないか）を確かめてから終わるので、先に閉じると受けていないと見て、受け入れたペアリングを消す
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	return reply, nil
}
