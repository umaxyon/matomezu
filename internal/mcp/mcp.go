// Package mcp は、AI に matomezu を MCP 公開ツールとして渡す MCP のサーバー（標準入出力で 1 行 1 つの JSON-RPC 2.0）。
//
// MCP 公開ツールは常駐のエンドポイント(MCP)（/api/ai/...）を呼ぶ。アクションは 1 つずつ MCP 公開ツールにせず、actions（今使えるアクションの一覧などを返す）で今使えるものを読み、
// perform で行う。追加プラグインを足し・外しても、MCP 公開ツールの一覧は変わらない。
package mcp

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// Bytes は、Post の本文を JSON にせず、そのまま送るバイト列（application/octet-stream）
type Bytes []byte

// API は常駐のエンドポイント(MCP)を呼ぶ口。header は送るヘッダ、戻りの 2 つ目は呼び出しの結果のヘッダ
type API interface {
	Get(path string, header http.Header) (json.RawMessage, http.Header, error)
	Post(path string, body any, header http.Header) (json.RawMessage, http.Header, error)
}

// HostError は、常駐が 200 でない状態で答えた誤り。Error() は方法・パス・状態・常駐の文の 1 行
type HostError struct {
	Method string
	Path   string
	Status string // 状態の行（404 Not Found など）
	Code   int    // 状態の番号
	Text   string // 常駐の文
}

func (e *HostError) Error() string {
	return fmt.Sprintf("%s %s: %s %s", e.Method, e.Path, e.Status, e.Text)
}

// caller は MCP 公開ツールが常駐を呼ぶ口（conn がヘッダを足す）
type caller interface {
	Get(path string) (json.RawMessage, error)
	Post(path string, body any) (json.RawMessage, error)
}

// conn は 1 つの接続の状態。join で受けた参加の id を、その呼び出しのセッション id に結んで持ち、以後の呼び出しに添える。呼び出しの結果のヘッダの知らせは 1 回の呼び出しの間だけ持つ。
// 1 つの MCP のプロセスを、いくつものセッションが使い回す AI のプログラムがあるので、参加の id はセッション id ごとに持つ
type conn struct {
	panel        *PanelOptions
	api          API
	version      string
	experimental map[string]any // capabilities.experimental に載せる物（Options.Experimental）
	ai           string         // initialize で届いた clientInfo の名前と版
	joining      Joining        // join で常駐に添える事柄（環境名・ADE のワークスペース・AI の UI）
	// stoppedInTurn は、Options.StoppedInTurn（nil なら見ない）
	stoppedInTurn func(session string, meta json.RawMessage) string
	toldStopped   map[string]bool     // 部品が止まっていると、呼び出しの答えに添えて伝えたセッション id
	branch        func() string       // 呼び出しのたびに git のブランチを読む（読めなければ空）
	host          string              // AI のプログラムのプロセス id
	hostSpace     string              // host が通じる範囲の印（分からなければ空）
	hostSession   string              // AI のプログラムが MCP を立てたときのセッション id（分からなければ空）
	callSession   bool                // hostSession が無いとき、呼び出しの _meta のセッション id を代わりに添えるか
	sessions      bool                // 呼び出しが会話の id を運ぶ（プロセスがいくつもの会話を持つことがある）: 呼び出しの _meta のセッション id を CallSessionHeader で添える
	rootSession   func(string) string // 呼び出しの _meta のセッション id を、一番上の会話の id に替える（nil なら替えない）
	sessionPid    string              // セッションと同じだけ生きるプロセスの id（空は名乗らない）
	pidSpace      string              // sessionPid が通じる範囲の印（sessionPid を名乗るとき）
	meta          Meta                // _meta のセッション id とモデルの置き場所
	aiTitle       string              // 参加者の表に載せる AI の名前（空なら clientInfo の名前）
	readOnly      string              // 読むだけでない MCP 公開ツールを断る文（空なら断らない）
	readOnlyFor   func(string) string // 名乗った名前から readOnly を決める（nil なら見ない）
	callArg       CallArg             // _meta の代わりに、AI の側のフックが会話を書き足す引数（Name が空なら使わない）
	note          string              // AI に渡す説明の後ろに足す文（空なら足さない）
	joinedMax     int                 // 呼び出しの結果に添える、参加を伝える文の字数の上限（0 は上限なし）
	replaced      func() bool         // 呼び出しのたびに、この MCP を動かす本体が起動したあとに入れ替わったかを見る（nil なら見ない）
	participants  map[string]string   // join の呼び出しの結果で受けた参加の id。join の呼び出しのセッション id（無ければ空）ごと
	sessionID     string              // いま処理している呼び出しの _meta にあったセッション id
	subagent      string              // いま処理している呼び出しがサブエージェントの物なら、サブエージェント自身のセッション id（違うか分からなければ空）
	model         string              // いま処理している呼び出しの _meta にあったモデル（無ければ空）
	toolUse       string              // いま処理している呼び出しの _meta にあった、ツールの呼び出しの id（無ければ空）
	tool          string              // いま処理している MCP 公開ツールの名前（呼び出しの外では空）
	reached       bool                // いま処理している呼び出しが、常駐に届いたか
	notice        string              // いま処理している呼び出しの結果で届いた知らせ
	image         *imageBlock         // いま処理している呼び出しで、文のあとに渡す画像（read_image）
}

func (c *conn) header() http.Header {
	h := http.Header{}
	if c.host != "" {
		h.Set(aiwire.HostHeader, c.host)
		if c.hostSpace != "" {
			h.Set(aiwire.HostSpaceHeader, c.hostSpace)
		}
	}
	if c.sessionPid != "" {
		h.Set(aiwire.SessionPidHeader, c.sessionPid)
		h.Set(aiwire.SessionPidSpaceHeader, c.pidSpace)
	}
	hostSession := c.programSession()
	if hostSession != "" {
		h.Set(aiwire.HostSessionHeader, hostSession)
	}
	if c.sessions && c.sessionID != "" {
		h.Set(aiwire.CallSessionHeader, c.sessionID)
	}
	if c.subagent != "" {
		h.Set(aiwire.CallSubagentHeader, c.subagent)
	}
	if c.toolUse != "" {
		h.Set(aiwire.CallToolUseHeader, c.toolUse)
	}
	if c.tool != "" {
		h.Set(aiwire.ToolHeader, c.tool)
	}
	if c.joinedMax > 0 {
		h.Set(aiwire.JoinedMaxHeader, strconv.Itoa(c.joinedMax))
	}
	if c.replaced != nil && c.replaced() {
		h.Set(aiwire.ExeReplacedHeader, "1")
	}
	// 参加の id が無くても、セッション id を添えれば、常駐がそれに結ばれた参加者を引く（MCP が起動し直されたとき）ので、ブランチとモデルも添える
	p := c.participant()
	if p != "" {
		h.Set(aiwire.ParticipantHeader, p)
	}
	if p != "" || hostSession != "" {
		h.Set(aiwire.BranchHeader, url.QueryEscape(c.branch()))
		if c.model != "" {
			h.Set(aiwire.ModelHeader, url.QueryEscape(c.model))
		}
	}
	return h
}

// programSession は、AI のプログラムが MCP を立てたときのセッション id（無ければ、名乗るときだけ、いま処理している呼び出しのセッション id）
func (c *conn) programSession() string {
	if c.hostSession == "" && c.callSession {
		return c.sessionID
	}
	return c.hostSession
}

// participant は、いま処理している呼び出しの参加の id（無ければ空）。セッション id が同じ参加者があればそれ。
// 無ければ、参加者が 1 人だけで、その人か呼び出しのどちらかにセッション id が無いときだけ、その人（セッション id を一方だけ添える AI のため）。
// どちらにもセッション id があって違うときは、ほかのセッションの参加者を添えない
func (c *conn) participant() string {
	if p, ok := c.participants[c.sessionID]; ok {
		return p
	}
	if len(c.participants) != 1 {
		return ""
	}
	for session, p := range c.participants {
		if session == "" || c.sessionID == "" {
			return p
		}
	}
	return ""
}

// heard は、常駐から届いた HTTP レスポンスのヘッダ h にある知らせを、MCP の呼び出しの結果に追加する（1 回の呼び出しで常駐に何度も問い合わせることがある）
func (c *conn) heard(h http.Header) {
	if v := h.Get(aiwire.NoticeHeader); v != "" {
		if text, err := url.QueryUnescape(v); err == nil {
			if c.notice != "" {
				c.notice += "\n"
			}
			c.notice += text
		}
	}
}

func (c *conn) Get(path string) (json.RawMessage, error) {
	c.reached = true
	out, h, err := c.api.Get(path, c.header())
	c.heard(h)
	return out, err
}

func (c *conn) Post(path string, body any) (json.RawMessage, error) {
	c.reached = true
	out, h, err := c.api.Post(path, body, c.header())
	c.heard(h)
	return out, err
}

// protocolVersion は、AI の側が版を言わなかったときに答える MCP の版
const protocolVersion = "2025-06-18"

type request struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type response struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

// Joining は、join で常駐に添える、AI がどこで動いているかの事柄（参加の頼みの引数になる）
type Joining struct {
	Env          string        // 環境名
	AdeWorkspace func() string // join のときに、AI が動いている ADE のワークスペースの名前を読む（nil なら添えない）
	AiUi         string        // 利用者がその会話と話している AI の UI（空なら添えない）
	// Repository は、join のときに、セッション session の会話の作業フォルダに Git のリポジトリがあるかを見る（aiwire.RepositoryFound・RepositoryNone。分からなければ空で、添えない。nil なら見ない）
	Repository func(session string) string
	// StoppedFix は、join のときに、AI のプログラムがセッション session の会話の matomezu の部品を止めているかを見て、利用者がそれを直す操作を返す（止めていないか分からなければ空。nil なら見ない）
	StoppedFix func(session string) string
	// Refuse は、join の頼みを常駐に送る前に、AI のプログラムの開き方のために、セッション session の会話の join を断るかを見る（断らないか分からなければ nil を返す。nil なら見ない）
	Refuse func(session string) *JoinRefusal
}

// Options は、Serve が MCP のサーバーとして名乗る事柄と、常駐に添える事柄
type Options struct {
	Panel *PanelOptions // 会話の横に MCP Apps の画面を開ける部品
	// Experimental は、initialize の答えの capabilities.experimental に載せる物（AI のプログラムごとの口の名前 → 値。空なら載せない）
	Experimental map[string]any
	Version      string        // matomezu の版
	Joining      Joining       // join で常駐に添える事柄
	Branch       func() string // git のブランチを読む関数（参加の id と一緒に常駐に添える）
	// Host は AI のプログラムのプロセス id、HostSession は AI のプログラムが MCP を立てたときのセッション id（どちらもいつも添える。送り先エッジに書く物）。
	// HostSpace は Host が通じる範囲の印（分からなければ空）
	Host, HostSpace, HostSession string
	// SessionPid が空でなければ、それがセッションと同じだけ生きるプロセスだと名乗り（PidSpace はその印）、居なくなったら、常駐が退室させる
	SessionPid, PidSpace string
	// StoppedInTurn は、AI のプログラムが、セッション session の呼び出し（_meta が meta）のターンで matomezu の部品を止めているかを見て、利用者がそれを直す操作を返す
	// （止めていないか分からなければ空。nil なら見ない）。呼び出しのたびに見て、答えに 1 つのセッションで 1 度だけ添える
	StoppedInTurn func(session string, meta json.RawMessage) string
	Meta          Meta    // 呼び出しの _meta のどこにセッション id とモデルがあるか
	CallArg       CallArg // 呼び出しの _meta に会話が無く、AI の側のフックが引数に書き足すとき（Name が空なら使わない）
	// AI は、参加者の表に載せる AI の名前（clientInfo にほかの名前を書く AI のプログラムのとき。空なら clientInfo の名前と版）
	AI string
	// ReadOnly は、読むだけでない MCP 公開ツール（join も）を断る文（空なら断らない）
	ReadOnly string
	// ReadOnlyFor は、initialize で名乗った AI のプログラムの名前 client から、ReadOnly と同じ文を決める（空なら断らない。nil なら見ない）
	ReadOnlyFor func(client string) string
	// CallSession は、HostSession が無いとき、呼び出しの _meta のセッション id を代わりに添えるか（常駐がそれに結ばれた参加者を引き、
	// 無ければ Host の参加者を引く。AI のプログラムのプロセスがいくつもの会話を持つなら、SessionPid で会話ごとのプロセスを名乗るか、Sessions も立てる（常駐が Host で引かなくなる）ときだけ。でないと、同じプロセス id のほかの会話の参加者を引く）
	CallSession bool
	// Sessions は、呼び出しが会話の id を運ぶか（AI のプログラムのプロセスがいくつもの会話を持つことがある。呼び出しの _meta のセッション id を、常駐に CallSessionHeader で添える）
	Sessions bool
	// RootSession は、呼び出しの _meta のセッション id を、一番上の会話の id に替える（サブエージェントの会話の呼び出しを、それを始めた会話の参加者として数えるため。
	// _meta にサブエージェント自身の会話の id しか無い AI のプログラムのとき。nil なら替えない）
	RootSession func(session string) string
	Note        string // AI に渡す説明（instructions）の後ろに足す文（空なら足さない）
	JoinedMax   int    // 呼び出しの結果に添える、参加を伝える文の字数の上限（常駐に名乗る。0 は上限なし）
	// Replaced は、この MCP を動かす本体が、起動したあとに入れ替わったか（呼び出しのたびに見て、そうなら常駐に ExeReplacedHeader で添える。nil なら見ない）
	Replaced func() bool
}

// Serve は in から頼みを読み、out に答えを書く。in が終わると戻る
func Serve(in io.Reader, out io.Writer, api API, o Options) error {
	c := &conn{api: api, panel: o.Panel, version: o.Version, callArg: o.CallArg, readOnly: o.ReadOnly, readOnlyFor: o.ReadOnlyFor, aiTitle: o.AI, experimental: o.Experimental, ai: aiName(o.AI, ""), joining: o.Joining, stoppedInTurn: o.StoppedInTurn, toldStopped: map[string]bool{}, branch: o.Branch, host: o.Host, hostSpace: o.HostSpace, hostSession: o.HostSession, callSession: o.CallSession, sessions: o.Sessions, rootSession: o.RootSession, sessionPid: o.SessionPid, pidSpace: o.PidSpace, meta: o.Meta, note: o.Note, joinedMax: o.JoinedMax, replaced: o.Replaced, participants: map[string]string{}}
	var mu sync.Mutex
	enc := json.NewEncoder(out)
	write := func(r response) {
		mu.Lock()
		defer mu.Unlock()
		_ = enc.Encode(r)
	}
	sc := bufio.NewScanner(in)
	sc.Buffer(make([]byte, 0, 1<<16), 16<<20)
	for sc.Scan() {
		var req request
		if err := json.Unmarshal(sc.Bytes(), &req); err != nil {
			write(response{JSONRPC: "2.0", ID: json.RawMessage("null"), Error: &rpcError{-32700, "parse error"}})
			continue
		}
		if len(req.ID) == 0 {
			continue // 知らせ（notifications/initialized など）には答えない
		}
		result, err := handle(req, c)
		if err != nil {
			write(response{JSONRPC: "2.0", ID: req.ID, Error: err})
			continue
		}
		write(response{JSONRPC: "2.0", ID: req.ID, Result: result})
	}
	return sc.Err()
}

func handle(req request, c *conn) (any, *rpcError) {
	switch req.Method {
	case "initialize":
		var p struct {
			ProtocolVersion string `json:"protocolVersion"`
			ClientInfo      struct {
				Name    string `json:"name"`
				Version string `json:"version"`
			} `json:"clientInfo"`
		}
		_ = json.Unmarshal(req.Params, &p)
		if c.aiTitle == "" {
			c.ai = aiName(p.ClientInfo.Name, p.ClientInfo.Version)
		}
		if c.readOnly == "" && c.readOnlyFor != nil {
			c.readOnly = c.readOnlyFor(p.ClientInfo.Name)
		}
		v := p.ProtocolVersion
		if v == "" {
			v = protocolVersion
		}
		capabilities := map[string]any{"tools": map[string]any{}}
		if c.panel != nil {
			capabilities["resources"] = map[string]any{}
		}
		if len(c.experimental) > 0 {
			capabilities["experimental"] = c.experimental
		}
		return map[string]any{
			"protocolVersion": v,
			"capabilities":    capabilities,
			"serverInfo":      map[string]any{"name": "matomezu", "version": c.version},
			"instructions":    strings.TrimSpace(instructions + " " + c.note),
		}, nil
	case "ping":
		return map[string]any{}, nil
	case "tools/list":
		list := listTools(c.callArg)
		if c.panel != nil && c.readOnly == "" {
			list = append(list, panelTools()...)
		}
		return map[string]any{"tools": list}, nil
	case "resources/list", "resources/read", "resources/templates/list":
		if c.panel != nil && c.readOnly == "" {
			return c.panelResource(req)
		}
		return nil, &rpcError{-32601, "method not found"}
	case "tools/call":
		var p struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
			Meta      json.RawMessage `json:"_meta"`
		}
		if err := json.Unmarshal(req.Params, &p); err != nil {
			return nil, &rpcError{-32602, "invalid params"}
		}
		if c.readOnly != "" && !ReadOnly(p.Name) {
			return map[string]any{"content": []map[string]any{{"type": "text", "text": c.readOnly}}}, nil
		}
		if c.callArg.Name != "" {
			p.Arguments, p.Meta = c.callArg.take(p.Arguments)
			if p.Meta != nil && c.callArg.Written != nil {
				p.Meta = c.callArg.Written(p.Meta)
			}
		}
		var own string
		c.sessionID, own, c.model, c.toolUse = fromMeta(p.Meta, c.meta)
		if c.callArg.Name != "" && c.sessionID == "" {
			message := c.callArg.Missing
			if c.callArg.Shown && p.Meta == nil {
				message = fmt.Sprintf("Retry this tool call with `%s` set to `{}` at the top level of the tool arguments (for `perform`, alongside `action` and `args`).", c.callArg.Name)
			}
			return map[string]any{"content": []map[string]any{{"type": "text", "text": message}}}, nil
		}
		if c.panel != nil && (p.Name == panelShow || p.Name == panelSend) {
			return c.panelTool(p.Name, p.Meta, p.Arguments, own)
		}
		if c.rootSession != nil {
			c.sessionID = c.rootSession(c.sessionID)
		}
		c.subagent = ""
		if own != "" && own != c.sessionID {
			c.subagent = own
		}
		text, image, fault := callTool(c, p.Name, p.Arguments)
		if c.stoppedInTurn != nil && !c.toldStopped[c.sessionID] {
			if fix := c.stoppedInTurn(c.sessionID, p.Meta); fix != "" {
				c.toldStopped[c.sessionID] = true
				text += "\n" + partsStopped(fix)
			}
		}
		content := []map[string]any{{"type": "text", "text": text}}
		if image != nil {
			content = append(content, map[string]any{"type": "image", "data": image.data, "mimeType": image.mime})
		}
		return map[string]any{"content": content, "isError": fault}, nil
	default:
		return nil, &rpcError{-32601, fmt.Sprintf("method not found: %s", req.Method)}
	}
}

// Meta は、tools/call の _meta のどこに、AI が添えたセッション id とモデルがあるか（JSON Pointer。AI のプログラムごとの置き場所は、そのプログラムの部品が渡す）
type Meta struct {
	Session []string // セッション id の置き場所。前の物から順に見て、空でない最初の物
	Own     string   // 呼び出した会話自身のセッション id の置き場所（Session がサブエージェントの呼び出しで一番上の会話の id を指すとき。空なら Session と同じ）
	Model   string   // モデルの置き場所（空なら読まない）
	ToolUse string   // ツールの呼び出しの id の置き場所（空なら読まない。aiwire.CallToolUseHeader）
}

// CallArg は、_meta に会話を書かない AI のプログラムのための、AI の側のフックが _meta の代わりの物（同じ形のオブジェクト）を書き足す引数。
// 引数の確かめ（知らない名前を断る）の前に抜き取る。無い呼び出しは、どの会話の物か分からないので断る（ほかの会話の参加者の呼び出しと取り違えない）
type CallArg struct {
	Name    string // 引数の名前
	Missing string // フックが会話を書き足していないときに AI に返す文
	// Shown なら、この引数を必須としてツールの入力の形に出す（フックに来るツールの名前だけでは、どの MCP の物か分からない AI のプログラムで、この引数のある呼び出しだけをフックが書き換える）
	Shown bool
	// Written は、抜き取った物から、フックが書いたと確かめた物を返す（フックの物でなければ、会話の無い {}）。nil なら確かめない
	Written func(meta json.RawMessage) json.RawMessage
}

// take は、引数 args から Name の物を抜き取り、残りの引数と、抜き取った物を返す（付け忘れなら nil、空の {} もそのまま返す）
func (a CallArg) take(args json.RawMessage) (rest, meta json.RawMessage) {
	var m map[string]json.RawMessage
	if json.Unmarshal(args, &m) != nil {
		return args, nil
	}
	meta = m[a.Name]
	if meta == nil {
		return args, nil
	}
	delete(m, a.Name)
	rest, err := json.Marshal(m)
	if err != nil {
		return args, nil
	}
	return rest, meta
}

// commonMetaSession は、AI のプログラムを問わず見るセッション id の置き場所（AI の名前の付かない鍵。Meta.Session の前に見る）
var commonMetaSession = []string{"/sessionId", "/threadId"}

// fromMeta は、tools/call の _meta から、AI が添えたセッション id と、呼び出した会話自身のセッション id と、モデルと、ツールの呼び出しの id を keys の置き場所で読む（無ければ空）
func fromMeta(meta json.RawMessage, keys Meta) (sessionID, own, model, toolUse string) {
	var m any
	if len(meta) == 0 || json.Unmarshal(meta, &m) != nil {
		return "", "", "", ""
	}
	for _, at := range append(append([]string{}, commonMetaSession...), keys.Session...) {
		if sessionID = stringAt(m, at); sessionID != "" {
			break
		}
	}
	own = sessionID
	if keys.Own != "" {
		own = stringAt(m, keys.Own)
	}
	if keys.Model != "" {
		model = stringAt(m, keys.Model)
	}
	if keys.ToolUse != "" {
		toolUse = stringAt(m, keys.ToolUse)
	}
	return sessionID, own, model, toolUse
}

// stringAt は、v の中の JSON Pointer pointer の所にある文字（無いか文字でなければ空）
func stringAt(v any, pointer string) string {
	if !strings.HasPrefix(pointer, "/") {
		return ""
	}
	for _, token := range strings.Split(pointer[1:], "/") {
		obj, ok := v.(map[string]any)
		if !ok {
			return ""
		}
		if v, ok = obj[strings.NewReplacer("~1", "/", "~0", "~").Replace(token)]; !ok {
			return ""
		}
	}
	str, _ := v.(string)
	return str
}

// aiName は clientInfo の名前と版から、参加者の表に載せる AI の名前（40 字まで）を作る
func aiName(name, version string) string {
	n := name
	if version != "" {
		n += " " + version
	}
	if n == "" {
		return "unknown"
	}
	return cutRunes(n, 40)
}

// cutRunes は、文 text の先頭の max 字
func cutRunes(text string, max int) string {
	if r := []rune(text); len(r) > max {
		return string(r[:max])
	}
	return text
}
