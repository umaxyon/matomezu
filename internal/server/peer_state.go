package server

// ペアリングしたホストの様子（ホストどうしの入口が開いているあいだ）。ペアリングの頼みのやり取りは pairing.go。
// ペアリングしたホスト: 利用者がペアリングを解いたら（常駐が消したのでなく）、相手の Pinned の口に知らせる。相手が「ペアリングしていない」と答えたら、自分の側も消す。
// つながっているか・最後につながった時刻・待ち受けアドレス・相手の今の名前は、常駐だけが持つ（mDNS で見えたときと、窓が確かめを頼んだときに、相手の口で確かめる）

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/peer"
	"github.com/umaxyon/matomezu/internal/storage"
)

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
	Avatar      string    `json:"avatar,omitempty"`     // 相手のアバターのアセットの id（ペアリングしたホストのレコードの物を HostPeers が入れる）
	ScreenPort  int       `json:"screenPort,omitempty"` // 相手の画面のポート（最後に hello で聞いた物。名乗らない古い版の相手は無し）
	OS          HostOS    `json:"os,omitempty"`         // 相手の動いている OS（最後に hello で聞いた物。名乗らない古い版の相手と知らない値は無し）
	sameMachine bool      // 同機ホストか（最後に hello で聞いた機の証拠が、このホストの機の鍵で作った物と同じ。画面には出さない）
	Workrooms   []RoomRow `json:"workrooms,omitempty"` // 相手のワークルームの一覧の写し（つながっていて、写しのあるときだけ）
	// 相手が、このホストからのプラグインメッセージを許可しているかと、相手の有効のプラグインの id と版（つながっていて、写しのあるときだけ。無ければ分からない）
	AcceptsPluginMessages *bool            `json:"acceptsPluginMessages,omitempty"`
	EnabledPlugins        *[]EnabledPlugin `json:"enabledPlugins,omitempty"` // 両方あるか、両方無いか
	HeldMessages          []HeldRow        `json:"heldMessages,omitempty"`   // そのホストへの未配達のメッセージ（送った順。held_message.go）
	// HeldWhy は、そのホストへの未配達のメッセージが、最後に届かなかった理由（no-window・unreachable・no-answer。まだ運んでいなければ無い。held_message.go）
	HeldWhy *HeldWhy `json:"heldWhy,omitempty"`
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
	fetching map[string]int // fetchOnce の鍵 → その様子
	// リバース接続（peer_reverse.go）
	reverseIn  map[string]*http.Client // ペアリングしたホスト id → 相手が張って、こちらが預かった接続の上で頼むクライアント
	reverseOut map[string]*reverseDial // ペアリングしたホスト id → こちらが相手へ張り続ける物
	reverseGen int                     // 入口を閉じるたびに 1 つ進める（閉じる前に受け始めたリバース接続を、閉じたあとで預からない）
	// ワークルームの一覧（peer_rooms.go）
	rooms      localRooms           // 自分の一覧
	copies     map[string]*peerCopy // ペアリングしたホスト id → 相手の写し（つながりが切れたら捨てる）
	roomsKick  chan struct{}
	lapseTimer *time.Timer // 自分の一覧の作り直しの予約（参加の有効時間が過ぎる時点。peer_rooms.go の scheduleLapseLocked）
	roomSeq    uint64      // 一覧の行の様子が変わった順の通し番号（自分の一覧と写しで共に使う。このホストの中だけの物）
	// hello の確かめ（peers.go の checkPeer）。同じ相手への確かめが重なっても、後に頼んだ物の答えだけを映す
	helloAsked map[string]uint64 // ペアリングしたホスト id → 最後に頼んだ確かめの番号
	helloShown map[string]uint64 // ペアリングしたホスト id → 様子とレコードに映した答えの一番新しい番号
	sightedAt  map[string]string // ペアリングしたホスト id → 最後に知らせ（mDNS）で見えた所（「いなくなる」なら空。peers.go の sighted）
	noteMu     sync.Mutex        // 聞いた物をレコードに書くのを 1 つずつにする（番号を見てから書き終えるまで持つ）
}

func newPeerState() *peerState {
	return &peerState{
		incoming: map[string]*incomingPairing{}, live: map[string]*PeerLive{}, known: map[string]pairedHostRecord{}, dropping: map[string]bool{}, kick: make(chan struct{}, 1), moved: make(chan struct{}),
		reverseIn: map[string]*http.Client{}, reverseOut: map[string]*reverseDial{},
		rooms:  localRooms{epoch: newRandomID(), rows: map[string]roomEntry{}},
		copies: map[string]*peerCopy{}, fetching: map[string]int{}, roomsKick: make(chan struct{}, 1),
		helloAsked: map[string]uint64{}, helloShown: map[string]uint64{}, sightedAt: map[string]string{},
	}
}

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
	return h.performHostRoleWith(pick, args, on, nil)
}

// performHostRoleWith は、performHostRole を、ペアリングしたホストから取った物 taken（無ければ nil）を添えて行う
func (h *Hub) performHostRoleWith(pick func(engine.HostActions) string, args any, on string, taken *takenFiles) (Performed, error) {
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
	p := performOne(action, b, target)
	p.taken = taken
	return h.Perform(p)
}

func addPairingRequest(a engine.HostActions) string { return a.AddPairingRequest }

func removePairingRequest(a engine.HostActions) string { return a.RemovePairingRequest }

func addPairedHost(a engine.HostActions) string { return a.AddPairedHost }

func removePairedHost(a engine.HostActions) string { return a.RemovePairedHost }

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
		delete(ps.sightedAt, id)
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
	resp, err := c.Post(base+peer.UnpairPath, "application/json", nil)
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
	held, why := h.heldRows()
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
		l.HeldMessages, l.HeldWhy = held[id], nil
		if len(held[id]) > 0 {
			l.HeldWhy = why[id]
		}
		if l.State == PeerConnected {
			l.Workrooms, l.ReverseOnly = ps.roomsOfLocked(id), ps.reverseOnlyLocked(id)
			if p := ps.pluginsOfLocked(id); p != nil {
				accepts, enabled := p.accepts, slices.Clone(p.enabled)
				l.AcceptsPluginMessages, l.EnabledPlugins = &accepts, &enabled
			}
		}
		out.Paired = append(out.Paired, l)
	}
	slices.SortFunc(out.Paired, func(a, b PeerLive) int { return strings.Compare(a.HostID, b.HostID) })
	if ps.beacon != nil {
		for _, s := range ps.beacon.Found() {
			if _, paired := ps.known[s.HostID]; paired || s.Protocol != int(e.proto.Load()) {
				continue
			}
			name, userName := clipName(s.Name), clipName(s.UserName)
			out.Found = append(out.Found, FoundHost{
				HostID: s.HostID, Name: name, UserName: userName, Label: hostLabel(name, userName, s.HostID),
				Addr: net.JoinHostPort(s.Addr, strconv.Itoa(s.Port)),
			})
		}
	}
	for from, in := range ps.incoming {
		if in.request != "" && in.request != requestPutting {
			out.Requests = append(out.Requests, PairingRequestLabel{Request: in.request, Label: hostLabel(in.commit.Name, in.commit.UserName, from)})
		}
	}
	slices.SortFunc(out.Requests, func(a, b PairingRequestLabel) int { return strings.Compare(a.Request, b.Request) })
	if ps.outgoing != nil {
		p := *ps.outgoing
		p.Label = hostLabel(p.Name, p.UserName, p.HostID)
		out.Pairing = &p
	}
	return out
}

// tellPeers は、ほかのホストの様子の写しを窓に知らせる。写しを取ってから送り終えるまで tellPeersMu を持ち、
// 並んで呼ばれても、先に取った古い写しが後の写しのあとに届かないようにする（写しは ps.mu を取るので、h.mu の外で取る）
func (h *Hub) tellPeers() {
	h.tellPeersMu.Lock()
	defer h.tellPeersMu.Unlock()
	p := h.HostPeers()
	h.mu.Lock()
	h.broadcast("host-peers", p)
	h.mu.Unlock()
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

// peerHeard は、ペアリングしたホストから hello で聞いた名前とアバター（アセットの id。無いか、まだ取れていなければ空）。picture は、置き場にまだ無いので取ったアバターの画像（無ければ nil）
type peerHeard struct {
	Name, UserName, Avatar string
	picture                *storage.Asset
}

// noteConnected は、ペアリングしたホスト id とつながったと確かめたとき: そのホストへの未配達のメッセージ（ホスト接続待ち）を送り直し、聞いた物 heard（nil なら聞いていない）がレコードと違うか、
// レコードの最後につながった時刻が connectedStampEvery より古ければ、レコードを書き直す（ps.mu を持たずに呼ぶ）
func (h *Hub) noteConnected(id string, heard *peerHeard) {
	go h.resendHeldMessages(id, true) // そのホストへの未配達のメッセージ（ホスト接続待ち）を送り直す（held_message.go）
	h.connectedMu.Lock()
	defer h.connectedMu.Unlock()
	for _, r := range h.pairedHostRecords() {
		if r.HostID != id {
			continue
		}
		args := map[string]any{}
		var taken *takenFiles
		if heard != nil {
			name, userName := heard.Name, heard.UserName
			if name != r.Name || userName != r.UserName || heard.Avatar != r.Avatar {
				args = map[string]any{"name": name, "userName": userName, "avatar": heard.Avatar}
				if heard.picture != nil {
					taken = &takenFiles{}
					_ = taken.addAsset(*heard.picture) // メモリに持つので失敗しない
				}
			}
		}
		if len(args) == 0 && !connectedStampDue(r.LastConnectedAt, time.Now()) {
			return
		}
		if done, err := h.performHostRoleWith(markPairedHostConnected, args, r.ID, taken); err != nil || !done.OK {
			fmt.Fprintln(os.Stderr, "hosts: could not write that the paired host is connected:", err, done.Detail)
		} else if taken != nil {
			h.countPeerAvatarLocked(id, len(heard.picture.Bytes))
		}
	}
}

// fetchOnce の鍵ごとの様子
const (
	fetchIdle  = 0 // していない（map に無い）
	fetchBusy  = 1 // している
	fetchAgain = 2 // している間にまた頼まれた
)

// fetchOnce は、鍵 key ごとに、fetch を 1 つずつ行う（している間にまた頼まれたら、終わってからもう 1 度。ps.mu を持たずに呼ぶ）
func (ps *peerState) fetchOnce(key string, fetch func()) {
	ps.mu.Lock()
	if ps.fetching[key] != fetchIdle {
		ps.fetching[key] = fetchAgain
		ps.mu.Unlock()
		return
	}
	for {
		ps.fetching[key] = fetchBusy
		ps.mu.Unlock()
		fetch()
		ps.mu.Lock()
		if ps.fetching[key] != fetchAgain {
			delete(ps.fetching, key)
			ps.mu.Unlock()
			return
		}
	}
}

// peerClient は、ペアリングしたホスト hostID に、固定した鍵で頼む口
func peerClient(e *hostEntrance, hostID string) *http.Client {
	return peer.Client(e.config.Identity, hostID, int(e.proto.Load()), peerAskTimeout)
}
