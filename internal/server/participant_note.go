package server

// 常駐だけが持つ参加者の記録と、参加者が生きているか。アクションの結果が持つレコードは participants.go
// 参加者・ワークルームはアクションの結果（レコード）が持つ。ここが持つ常駐だけが持つ参加者の記録はアクションを通さない記録で、参加者の id ごとに
//   - 最後に呼ばれた時刻（参加者が決まった /api/ai の呼び出しのたびに更新。前に窓に知らせてから callsAnnounceGap 以上たっていたときだけ、置き場所に書いて窓に知らせる）
//   - セッション id（join のときに MCP が添えるか、ターンの始まりの AI のフックが結ぶ。置き場所に残す）と、それを結んだ所（join の MCP か、ターンの始まりの AI のフックか）
//   - 参加を伝えたかの印（置き場所に残す。伝えたのは、参加者が決まった呼び出しの結果のヘッダ、またはターンの始まりの AI のフック）
//   - 前の会話から移したか、同じ会話のまま空になったことを、その会話の AI にまだ伝えていない印（置き場所に残す。伝えるのはターンの始まりの AI のフック。join_session.go の tellAgainLocked）
//   - チャットスレッドの id（フックが talked に添える。置き場所に残す。AI のプログラムごと替わった新しい会話へ参加者を移すのに使う。join_session.go の rebindByThread）
//   - モデル（AI のフックが知らせる〈model.go〉か、MCP が X-Matomezu-Model ヘッダで添える。あとに届いた方を使う。置き場所に残し、変わったら窓に知らせる）
//   - 結んだセッションのコンテキストの量（AI のフックが知らせる〈context_use.go〉。置き場所に残し、変わったら窓に知らせる）
//   - git のブランチ（MCP が呼び出しのたびに X-Matomezu-Branch ヘッダで添える。変わったら置き場所に書いて窓に知らせる）
//   - MCP の本体が起動したあとに入れ替わったか（MCP が呼び出しのたびに、入れ替わっていれば X-Matomezu-Exe-Replaced ヘッダで添え、届くたびに置き換える。変わったら置き場所に書いて窓に知らせる。client_update.go）
//   - AI のプログラムのプロセス id と、それが通じる範囲の印（MCP が X-Matomezu-Host・X-Matomezu-Host-Space ヘッダで、フックが host・hostSpace で添える。置き場所に残す。
//     セッション id が変わったときに、同じプログラム（プロセス id が等しく、範囲の印が食い違わない。aiProgram.is）の参加者へ新しいセッション id を結び直すのに使う。
//     セッションの AI のプログラムが替わったときは、フックの添えたプロセス id へ送り先エッジを移す（join_session.go の followHost）。
//     join でセッション id を運んだ参加者は結び直さない。呼び出しがセッション id を運ぶ AIは、会話が変わると MCP も作り直され、
//     プロセス id は、ほかの会話と同じになりうるため）
//
// 受け入れた参加者は、AI のフックが参加を伝えるまで準備中（セッション id を join で運ぶ AI は受け入れた時点で準備中でない）。
// 準備中と要求中の参加の id は、MCP が名乗っても、最後に呼ばれた時刻・ブランチ・AI のプログラムのプロセス id・「参加しました」の知らせ・伝えた印を残さない（join の頼みに添えたプロセス id は、送り先エッジとして別に残す）。準備中の間は生きていない
//
// 生きているとは、最後に呼ばれてから、利用者の設定の参加の有効時間以内（最後に呼ばれた時刻は置き場所に残るので、起動し直しても続く）。

import (
	"encoding/json"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// participantNote は参加者 1 人の、常駐だけが持つ記録
type participantNote struct {
	SessionID       string            `json:"sessionId,omitempty"`       // セッション id（join のときに MCP が添えたか、ターンの始まりの AI のフックが結んだ）
	BoundBy         string            `json:"boundBy,omitempty"`         // セッション id を結んだ所（boundByJoin か boundByHook。空は boundByHook と同じ）
	Told            bool              `json:"told,omitempty"`            // 参加（joined）を AI に伝えた
	JoinedReply     *heldReply        `json:"joinedReply,omitempty"`     // 呼び出しの結果に載せて、AI に渡ったかをまだ確かめていない「参加しました」（replied.go）
	Carried         bool              `json:"carried,omitempty"`         // 前の会話から移したか、同じ会話のまま空になったことを、その会話の AI にまだ伝えていない
	LeftSessions    []string          `json:"leftSessions,omitempty"`    // 移る前にいた会話のセッション id（carrySession。新しい方から leftSessionsMax 個まで）
	ChatThread      string            `json:"chatThread,omitempty"`      // 結んだ会話を動かすチャットスレッドの id（フックが添える。中身は AI の事情で、常駐は照らすだけ）
	Called          string            `json:"called,omitempty"`          // 最後に呼ばれた時点（置き場所に残す。生きているかも、この時刻で決める。書くのは窓に知らせ直すときだけ）
	Model           string            `json:"model,omitempty"`           // AI のフックが知らせたか、MCP が添えたモデル（あとに届いた方）
	Effort          string            `json:"effort,omitempty"`          // AI のフックが知らせた、モデルの effort（high など。分からないか、effort の無いモデルなら空）
	ContextUse      aiwire.ContextUse `json:"contextUse,omitzero"`       // 結んだセッションの今のコンテキストの量（AI のフックが知らせた。分からなければ noContextUse で省く。context_use.go）
	Branch          string            `json:"branch,omitempty"`          // MCP が添えた git のブランチ
	Repository      string            `json:"repository,omitempty"`      // 参加の頼みに MCP が添えた、作業フォルダに Git のリポジトリがあるか（aiwire.RepositoryFound・RepositoryNone。分からなければ空）
	Host            string            `json:"host,omitempty"`            // AI のプログラムのプロセス id（MCP とフックが添える）
	HostSpace       string            `json:"hostSpace,omitempty"`       // Host が通じる範囲の印（Host と一緒に書く。分からなければ空）
	WakeHost        string            `json:"wakeHost,omitempty"`        // 送り先エッジの AI のプログラムのプロセス id（join の頼みに MCP が添え、プロセスが替わるとフックが移す。followHost。結び直しには使わない。watch.go）
	WakeHostSpace   string            `json:"wakeHostSpace,omitempty"`   // WakeHost が通じる範囲の印（WakeHost と一緒に書く。分からなければ空）
	WakeSession     string            `json:"wakeSession,omitempty"`     // 送り先エッジのセッション id（join の頼みに MCP が添えた、AI のプログラムが MCP を立てたときの物。プロセスが替わるとフックが移す。followHost。watch.go）
	SessionPid      string            `json:"sessionPid,omitempty"`      // セッションと同じだけ生きるプロセスだと MCP が名乗ったプロセス id（居なくなったらセッションが終わった。名乗った呼び出しが書き、送り先エッジを移すときに消す）
	SessionPidSpace string            `json:"sessionPidSpace,omitempty"` // そのプロセス id が通じる範囲の印（常駐の印と同じときだけ、居るかを確かめる）
	RefreshModes    []string          `json:"refreshModes,omitempty"`    // 結んだ会話の AI のプログラムが名乗った、できるリフレッシュリクエストのやり方（aiwire.RefreshClear・RefreshCompact。話しかけのフックが添える。refresh.go）
	RefreshDue      refreshDue        `json:"dueRefresh,omitzero"`       // 受けたリフレッシュリクエスト（AI のプログラムの部品が訊いたら渡して RefreshLent へ移す。refresh.go）
	RefreshLent     refreshLent       `json:"lentRefresh,omitzero"`      // 部品に渡したリフレッシュリクエストと、渡したときの会話（済んだら消す。済まないままターンが終われば、できなかったと AI に 1 度伝えて消す。refresh.go）
	ClientUpdate    *clientUpdate     `json:"clientUpdate,omitempty"`    // 結んだ会話の AI ごとの部品が古いときの様子（古くなければ無い。話しかけのフックが届くたびに置き換える。client_update.go）
	// MCPExeReplaced は、呼び出しの MCP が、自分を動かす本体が入れ替わったと添えた（aiwire.ExeReplacedHeader。MCP の呼び出しが届くたびに置き換える。起動し直さないと新しい本体が入らない）
	MCPExeReplaced bool `json:"mcpExeReplaced,omitempty"`
	Ended          bool `json:"ended,omitempty"` // SessionPid が終わったと見た（覚えて、新しいプロセスを名乗るまで戻さない。watch_lines.go の wakeStateLocked）

	// HandoffAsked は、会話のクリアの頼みを、作業が替わった常駐メッセージのあとに先に渡した前の作業（同じ作業には 1 度。リフレッシュリクエストを受けたら消す。refresh.go）
	HandoffAsked *engine.WorkKey `json:"handoffAsked,omitempty"`
}

// live は、窓に知らせる参加者の様子（モデルとブランチと、結んだセッションのコンテキストの量と、名乗ったリフレッシュリクエストのやり方と、起動し直さないと部品か MCP の本体の更新が入らないか。空は省く）
func (n participantNote) live() participantLive {
	l := participantLive{Model: n.Model, Effort: n.Effort, Branch: n.Branch, Repository: n.Repository, ContextUse: n.ContextUse, RefreshModes: n.RefreshModes}
	if n.ClientUpdate.pendingRestart() || n.MCPExeReplaced {
		l.PendingUpdate = updateByRestart
	}
	return l
}

// participantLive は、窓に知らせる参加者 1 人の様子（Wake は、起こす知らせの通り道の様子 wakeStateLocked。engine.WakeNone は省く。
// ContextUse は、結ばれたセッションの今のコンテキストの量。分からなければ noContextUse で、省く。
// RefreshModes は、結んだ会話の AI のプログラムが名乗った、できるリフレッシュリクエストのやり方（名乗っていなければ省く）。
// PendingUpdate は、結んだ会話が起動し直さないと AI ごとの部品か MCP の本体の更新が入らないなら updateByRestart（ほかは省く。client_update.go）
type participantLive struct {
	Model         string            `json:"model,omitempty"`
	Effort        string            `json:"effort,omitempty"`
	Branch        string            `json:"branch,omitempty"`
	Repository    string            `json:"repository,omitempty"`
	Wake          string            `json:"wake,omitempty"`
	ContextUse    aiwire.ContextUse `json:"contextUse,omitzero"`
	RefreshModes  []string          `json:"refreshModes,omitempty"`
	PendingUpdate string            `json:"pendingUpdate,omitempty"`
	Stalled       bool              `json:"stalled,omitempty"`      // 停滞している（stall.go）
	WaitingWakes  int               `json:"waitingWakes,omitempty"` // 未配達のメッセージ（AI 未達）の数（waiting_wakes.go。0 は省く）
	// AskingPermission は、AI のプログラムがツールの使用の許可を利用者に求めていて、利用者がまだ答えていない（permission_ask.go の askingPermissionLocked）
	AskingPermission bool `json:"askingPermission,omitempty"`
	// WorkingUnreached は、起こす知らせの通り道が切れたまま、ターンの途中か（stall.go の workingUnreachedLocked）
	WorkingUnreached bool `json:"workingUnreached,omitempty"`
}

// equal は、様子 l と o が同じか（RefreshModes は並びで比べる。項目を足したら、ここにも足す）
func (l participantLive) equal(o participantLive) bool {
	return l.Model == o.Model && l.Effort == o.Effort && l.Branch == o.Branch && l.Repository == o.Repository && l.Wake == o.Wake && l.ContextUse == o.ContextUse &&
		slices.Equal(l.RefreshModes, o.RefreshModes) && l.PendingUpdate == o.PendingUpdate && l.Stalled == o.Stalled &&
		l.WaitingWakes == o.WaitingWakes && l.AskingPermission == o.AskingPermission &&
		l.WorkingUnreached == o.WorkingUnreached
}

// isZero は、知らせる様子が何も無いか
func (l participantLive) isZero() bool {
	return l.equal(participantLive{})
}

// liveLocked は、参加者 id の窓に知らせる様子（h.mu を持って呼ぶ）
func (h *Hub) liveLocked(id string) participantLive {
	n := h.participantNotes[id]
	l := n.live()
	now := time.Now()
	if w := h.wakeStateLocked(id, now); w != engine.WakeNone {
		l.Wake = w
	}
	l.RefreshModes = h.refreshModesLocked(id)
	l.Stalled = h.stalledLocked(id)
	l.AskingPermission = h.askingPermissionLocked(id)
	l.WorkingUnreached = h.workingUnreachedLocked(id, l.Wake)
	l.WaitingWakes = h.waitingWakesLocked(id, now, h.joinedParticipantsHeld())
	return l
}

// announceLive は、参加者 id の様子の全部を窓に知らせる（h.mu を持って呼ぶ）
func (h *Hub) announceLive(id string) {
	l := h.liveLocked(id)
	if l.WaitingWakes == 0 {
		delete(h.waitingShown, id)
	} else {
		if h.waitingShown == nil {
			h.waitingShown = map[string]int{}
		}
		h.waitingShown[id] = l.WaitingWakes
	}
	h.broadcast("participant-live", struct {
		Participant string `json:"participant"`
		participantLive
	}{id, l})
}

const (
	boundByJoin = "join" // join のときに MCP がセッション id を運んだ（MCP の呼び出しがセッション id を運ぶ AI）
	boundByHook = "hook" // ターンの始まりの AI のフックが会話の記録から結んだ
)

// ready は、受け入れたあとの参加者が準備中でない（参加者として数える）か。参加を伝えたか、join で MCP がセッション id を運んだとき
func (n participantNote) ready() bool { return n.Told || n.BoundBy == boundByJoin }

func (h *Hub) putParticipantNotes() error {
	body, err := json.Marshal(h.participantNotes)
	if err != nil {
		return err
	}
	return h.store.PutParticipantNotes(user, body)
}

// alive は、受け入れ済みの参加者 id が、時点 now で生きているか（aliveLocked）
func (h *Hub) alive(id string, now time.Time) (bool, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.aliveLocked(id, now)
}

// aliveLocked は、受け入れ済みの参加者 id が、時点 now で生きているか: 通り道の様子（wakeStateLocked）が reaches か、
// none で最後に呼ばれてから利用者の設定の参加の有効時間以内。lost・ended なら生きていない（h.mu を持って呼ぶ）
func (h *Hub) aliveLocked(id string, now time.Time) (bool, error) {
	return h.engine.ParticipantAlive(h.settings, h.participantNotes[id].Called, h.wakeStateLocked(id, now), now)
}
