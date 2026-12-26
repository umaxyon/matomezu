package server

// ペアリングの頼みのやり取り（ホストどうしの入口が開いているあいだ）。手順は peer/pairing.go。ペアリングしたホストの様子は peer_state.go。
//
// 受ける側（B）: ペアリングの頼みの口（Unpinned）が commit を受けたら乱数を返し、reveal を受けたら、ペアリングの頼みを載せる役のアクションを利用者として行い、
// 利用者の答えまで答えを返さずに待つ。A がつなぎを閉じた（やめた）・時間切れなら、頼みを消す役のアクションで消す。利用者が受け入れたかは、頼みが消えたあとに
// そのホスト id のペアリングしたホストが在るかで決める（在れば受け入れ、無ければ断り）。受け入れの答えを A に書けなければ、載せたペアリングしたホストをすぐ消す。
// 頼む側（A）: 窓の頼みで 1 つだけ頼み、その様子（接続確認コード・答え）を窓に知らせる。受け入れの答えが届いたら、ペアリングしたホストを載せる役のアクションを行う。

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
	"strconv"
	"strings"
	"time"
	"unicode"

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
	requestsAskUser = "ask-user" // 利用者が画面で承認するまで、送り先の AI に渡さない（既定）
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
	c.Name, c.UserName = clipName(c.Name), clipName(c.UserName)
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
		"hostId": from, "name": in.commit.Name, "userName": in.commit.UserName,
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

func mustJSON(v any) []byte {
	b, _ := json.Marshal(v)
	return b
}

// clipName は、相手のホストが名乗った名前を、レコードに入る 40 字までの 1 行に切る（改行と制御文字は空白にする）。相手から受け取った所で通す
func clipName(s string) string {
	return cutRunes(oneLineName(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, s)), 40)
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
	hello.Name, hello.UserName = clipName(hello.Name), clipName(hello.UserName)
	other := first.hostID
	if other == self.HostID {
		fail("refused", "self")
		return
	}
	code := peer.PairingCode(self.HostID, other, nonce, hello.Nonce)
	h.setPairing(e, mine, func(p *HostPairing) {
		p.Phase, p.HostID, p.Name, p.UserName, p.Code = "waiting", other, hello.Name, hello.UserName, code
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
	done, err := h.performHostRole(addPairedHost, map[string]any{"hostId": other, "name": hello.Name, "userName": hello.UserName, "addr": kept}, "")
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
