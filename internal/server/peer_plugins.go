package server

// ほかのホストのプラグイン: 常駐どうしが、自分の有効のプラグインの id と版（ビルトインプラグインも。その版は常駐の版）と、相手から届くプラグインメッセージを許可しているか（receiverPayloads）を伝え合い、
// 相手の分の写しを常駐だけが持つ（つながりが切れたら捨て、つながったときに取り直す）。画面のプラグインが usePairedHosts で読み、相手に問わずに決める。
// 変わったら、変わったとだけ知らせ（有効のプラグインならつながっている相手の全部に、許可なら変わった相手にだけ）、受けた側が取り直す。
// 古い版の相手は口を持たず（404）、写しを作らない（画面には分からないと出る）。届かない知らせは捨てる（次につながったときの取り直しで埋まる）
//
//	GET  /peer/v1/plugins  {"acceptsPluginMessages": 頼んだホストからのプラグインメッセージを許可しているか, "enabledPlugins": [{"id", "version"}]}
//	POST /peer/v1/plugins  （本文なし）変わった  204

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"unicode/utf16"

	"github.com/umaxyon/matomezu/internal/peer"
)

const (
	pluginsBodyMax   = 1 << 20 // 受ける答えの本文の上限（バイト。pluginsMax 件の、pluginIDMax の id と pluginVersionMax の版が UTF-8 で収まる大きさ）
	pluginsMax       = 500     // 受ける有効のプラグインの数の上限
	pluginIDMax      = 214     // プラグインの id の長さの上限（UTF-16 の単位。core/names.ts の PLUGIN_ID_MAX と同じ）。超える物は落とす
	pluginVersionMax = 256     // プラグインの版の長さの上限（バイト）。超える物は落とす（形は確かめない。常駐の版は semver とは限らない）
)

// EnabledPlugin は、有効のプラグイン 1 つ: id と、プラグインの版（追加プラグインは matomezu.json の version、ビルトインプラグインは常駐の版）
type EnabledPlugin struct {
	ID      string `json:"id"`
	Version string `json:"version"`
}

// pluginsAnswer は、GET /peer/v1/plugins の答え
type pluginsAnswer struct {
	AcceptsPluginMessages bool            `json:"acceptsPluginMessages"`
	EnabledPlugins        []EnabledPlugin `json:"enabledPlugins"`
}

// pluginCopy は、ペアリングしたホストのプラグインの写し
type pluginCopy struct {
	accepts bool            // 相手が、このホストからのプラグインメッセージを許可している
	enabled []EnabledPlugin // 相手の有効のプラグイン
}

// readPluginsAnswer は、GET /peer/v1/plugins の答え（状態 status・本文 body）の写し（id が pluginIDMax を、版が pluginVersionMax を超える物と、どちらかが空の物は落とす）。
// 口が無い（古い版）・答えなかった物は ok が false で、写しを変えない。答えたのに読めない物（形が違う・並びが無い・多すぎる）は nil で、写しを捨てる
func readPluginsAnswer(status int, body []byte) (got *pluginCopy, ok bool) {
	if status != http.StatusOK {
		return nil, false
	}
	var a pluginsAnswer
	if json.Unmarshal(body, &a) != nil || a.EnabledPlugins == nil || len(a.EnabledPlugins) > pluginsMax {
		return nil, true
	}
	enabled := slices.DeleteFunc(slices.Clone(a.EnabledPlugins), func(p EnabledPlugin) bool {
		return !fitsPluginID(p.ID) || p.Version == "" || len(p.Version) > pluginVersionMax
	})
	return &pluginCopy{accepts: a.AcceptsPluginMessages, enabled: enabled}, true
}

// fitsPluginID は、id が受けるプラグインの id か（空でなく、JS の文字列の長さで pluginIDMax まで）
func fitsPluginID(id string) bool {
	n := 0
	for _, r := range id { // 壊れた UTF-8 は U+FFFD（1 単位）に読む
		n += utf16.RuneLen(r)
	}
	return id != "" && n <= pluginIDMax
}

// peerPluginsGet は、頼んだペアリングしたホストに、このホストの有効のプラグインと、そのホストからのプラグインメッセージを許可しているかを答える
func (h *Hub) peerPluginsGet(w http.ResponseWriter, r *http.Request) {
	from, _ := peer.RequestHost(r)
	e := h.entrance.Load()
	if e == nil {
		http.Error(w, "closed", http.StatusServiceUnavailable)
		return
	}
	enabled, ok := h.EnabledPlugins()
	if !ok {
		http.Error(w, "closed", http.StatusServiceUnavailable) // SetHostEntrance は SetBuild のあとなので、来ない
		return
	}
	ps := e.peers
	ps.mu.Lock()
	accepts := ps.known[from].ReceiverPayloads == receiverPayloadsAccepted
	ps.mu.Unlock()
	writeJSON(w, pluginsAnswer{AcceptsPluginMessages: accepts, EnabledPlugins: enabled})
}

// peerPluginsPost は、相手のプラグインが変わったと受ける口: 取り直す
func (h *Hub) peerPluginsPost(w http.ResponseWriter, r *http.Request) {
	from, _ := peer.RequestHost(r)
	w.WriteHeader(http.StatusNoContent)
	if e := h.entrance.Load(); e != nil {
		go h.refetchPlugins(e, from)
	}
}

// refetchPlugins は、ペアリングしたホスト hostID のプラグインを取り直し、写しを直して窓に知らせる（fetchOnce。readPluginsAnswer）
func (h *Hub) refetchPlugins(e *hostEntrance, hostID string) {
	ps := e.peers
	ps.fetchOnce("plugins "+hostID, func() {
		ps.mu.Lock()
		_, paired := ps.known[hostID]
		ps.mu.Unlock()
		if !paired {
			return
		}
		c, base, ok := h.peerTarget(e, hostID)
		if !ok {
			return
		}
		resp, err := c.Get(base + "/peer/v1/plugins")
		if err != nil {
			return
		}
		b, _ := io.ReadAll(io.LimitReader(resp.Body, pluginsBodyMax))
		resp.Body.Close()
		got, ok := readPluginsAnswer(resp.StatusCode, b)
		if !ok {
			return
		}
		ps.mu.Lock()
		l := ps.live[hostID]
		if _, still := ps.known[hostID]; !still || l == nil || l.State != PeerConnected {
			ps.mu.Unlock()
			return
		}
		ps.copyLocked(hostID).plugins = got // 読めない答えなら nil（分からない）
		ps.mu.Unlock()
		h.tellPeers()
	})
}

// pluginsOfLocked は、ペアリングしたホスト hostID のプラグインの写し（無ければ nil。ps.mu を持って呼ぶ）
func (ps *peerState) pluginsOfLocked(hostID string) *pluginCopy {
	if c := ps.copies[hostID]; c != nil {
		return c.plugins
	}
	return nil
}

// tellPluginsChanged は、ペアリングしたホスト ids（nil ならつながっている全部）に、このホストのプラグインが変わったと知らせる（待たない。h.mu を持っていてもよい）
func (h *Hub) tellPluginsChanged(ids []string) {
	e := h.entrance.Load()
	if e == nil {
		return
	}
	go func() {
		ps := e.peers
		ps.mu.Lock()
		targets := ps.connectedLocked(ids)
		ps.mu.Unlock()
		h.postToPeers(e, targets, "/peer/v1/plugins", nil)
	}()
}

// connectedLocked は、ids（nil なら全部）のうち、つながっているペアリングしたホスト（ps.mu を持って呼ぶ）
func (ps *peerState) connectedLocked(ids []string) []string {
	var out []string
	for id := range ps.known {
		if ids != nil && !slices.Contains(ids, id) {
			continue
		}
		if l := ps.live[id]; l != nil && l.State == PeerConnected {
			out = append(out, id)
		}
	}
	return out
}

// postToPeers は、ペアリングしたホスト targets の口 path に body を送る（届かなければ捨てる。ps.mu を持たずに呼ぶ）
func (h *Hub) postToPeers(e *hostEntrance, targets []string, path string, body []byte) {
	for _, id := range targets {
		c, base, ok := h.peerTarget(e, id)
		if !ok {
			continue
		}
		resp, err := c.Post(base+path, "application/json", bytes.NewReader(body))
		if err != nil {
			continue
		}
		resp.Body.Close()
	}
}
