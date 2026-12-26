package server

// AI の参加: AI（MCP の join）が参加を頼む口と、参加者ごとの記録（常駐だけが持つ）。
// 参加を頼むと、参加者を作るアクションを行う（どのアクションかは、アクションの定義が runsWhenAIJoins で名乗る）。受け入れ済みの参加者が頼み直したら、頼み直しを書くアクション（役 rejoin-participant）を、利用者としてその参加者のレコードに行う（何を書き換えるかはアクションが決める）。利用者は、要求中の参加者を画面のしおりで見る。
// 同じ AI（参加の id・link・ai と env と sessionName が同じ）の要求が答えを待っている間は、頼み直しを断る（already-requested）。ただし、その要求のセッションが終わっていれば、
// 知らせずに要求を消して（セッションが終わったときに行うアクション。runsWhenAIEnds）、新しい要求を受ける。
// 同じ ai・env・sessionName の受け入れ済みの参加者がいれば、その参加者を使う（already-participating）。ただし、その参加者のセッションが終わっていれば、退室させて新しい要求を受ける。
// 参加者・ワークルームはアクションの結果（レコード）が持つ。ここが持つ常駐だけが持つ参加者の記録はアクションを通さない記録で、参加者の id ごとに
//   - 最後に呼ばれた時刻（参加者が決まった /api/ai の呼び出しのたびに更新。前に窓に知らせてから callsAnnounceGap 以上たっていたときだけ、置き場所に書いて窓に知らせる）
//   - セッション id（join のときに MCP が添えるか、ターンの始まりの AI のフックが結ぶ。置き場所に残す）と、それを結んだ所（join の MCP か、ターンの始まりの AI のフックか）
//   - 参加を伝えたかの印（置き場所に残す。伝えたのは、参加者が決まった呼び出しへの返事のヘッダ、またはターンの始まりの AI のフック）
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
// 参加の id は MCP が X-Matomezu-Participant ヘッダで毎回添え、「参加しました」の知らせは X-Matomezu-Notice ヘッダで 1 度だけ返す（値は URL エンコード）。
// 呼び出しの参加者は、参加の id か、無ければ AI のプログラムが MCP を立てたときのセッション id（X-Matomezu-Host-Session）に結ばれた参加者で決まる
// （MCP が起動し直されて参加の id を失ったとき。ai の包みが決め、participantOf で読む）。
// 参加の id かセッション id を添えるときは、ブランチ（X-Matomezu-Branch。値は URL エンコードで、git が無い・リポジトリでない・ブランチに居ないなら空）も添える。
// 呼び出しがモデルを運ぶ AI なら、モデル（X-Matomezu-Model。値は URL エンコード）も添える。AI のプログラムのプロセス id（X-Matomezu-Host）とその範囲の印（X-Matomezu-Host-Space）は join も含めていつも添える。
//
//	POST /api/ai/join  {"ai", "model", "env", "sessionName", "link", "sessionId", "workroom", "adeWorkspace", "aiUi"} 参加を頼む。{"ok", "participant"}、または弾いた理由 {"ok": false, "reason", "detail"}
//
// workroom は、AI が続けたい（またはその名前で始めたい）ワークルームの名前。その名前の受け入れ済みの参加者がいて、生きていれば断る（workroom-in-use）。
// そうでなければ、名前を添えた参加の要求を出す。引き継ぐか新しく始めるかは、利用者が受け入れのダイアログで選ぶ。
// 生きているとは、最後に呼ばれてから、利用者の設定の参加の有効時間以内（最後に呼ばれた時刻は置き場所に残るので、起動し直しても続く）。
// 呼び出しの参加者が決まっているか、同じ link の頼みは、これを見ずに、受け入れ済みの参加者のまま答える（参加の id の持ち主は、生きていなくても続けられる）

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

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
	l := participantLive{Model: n.Model, Effort: n.Effort, Branch: n.Branch, ContextUse: n.ContextUse, RefreshModes: n.RefreshModes}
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
	Wake          string            `json:"wake,omitempty"`
	ContextUse    aiwire.ContextUse `json:"contextUse,omitzero"`
	RefreshModes  []string          `json:"refreshModes,omitempty"`
	PendingUpdate string            `json:"pendingUpdate,omitempty"`
	Stalled       bool              `json:"stalled,omitempty"`      // 停滞している（stall.go）
	WaitingWakes  int               `json:"waitingWakes,omitempty"` // 未配達のメッセージ（AI 未達）の数（waiting_wakes.go。0 は省く）
	// AskingPermission は、AI のプログラムがツールの使用の許可を利用者に求めていて、利用者がまだ答えていない（stall.go の askingTools）
	AskingPermission bool `json:"askingPermission,omitempty"`
	// WorkingUnreached は、起こす知らせの通り道が切れたまま、ターンの途中か（stall.go の workingUnreachedLocked）
	WorkingUnreached bool `json:"workingUnreached,omitempty"`
}

// equal は、様子 l と o が同じか（RefreshModes は並びで比べる。項目を足したら、ここにも足す）
func (l participantLive) equal(o participantLive) bool {
	return l.Model == o.Model && l.Effort == o.Effort && l.Branch == o.Branch && l.Wake == o.Wake && l.ContextUse == o.ContextUse &&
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

// participantRecord は参加者のレコード（役 participants）のうち、常駐が読む所（core/def/subject.ts の SUBJECT_ROLE_FIELDS）。Workroom は入っているワークルームの id
type participantRecord struct {
	ID          string `json:"id"`
	State       string `json:"state"`
	AI          string `json:"ai"`
	Model       string `json:"model"`
	Env         string `json:"env"`
	SessionName string `json:"sessionName"`
	Link        string `json:"link"`
	Workroom    string `json:"workroom"`
	RequestedAt string `json:"requestedAt"`
	JoinedAt    string `json:"joinedAt"` // 受け入れた時点（受け入れ済みだけ）
	AiUi        string `json:"aiUi"`     // AI の UI（分からなければ空。list_workrooms の行に添える）
}

// 参加者の state の値（core/def/subject.ts の PARTICIPANT_STATES）
const (
	stateRequested = "requested" // 要求中
	stateJoined    = "joined"    // 受け入れ済みで、ワークルームに入っている
)

// accepted は、受け入れ済み（ワークルームに入っている）か
func (s participantRecord) accepted() bool { return s.State == stateJoined }

// sitting は、参加（要求）中か: 要求中か、受け入れ済み
func (s participantRecord) sitting() bool { return s.State == stateRequested || s.accepted() }

// workroomRecord はワークルームのレコード（役 workrooms）のうち、常駐が読む所
type workroomRecord struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// JoinRequest は AI の参加の頼み。Participant は呼び出しに付いていた参加の id（無ければ空）
type JoinRequest struct {
	AI              string `json:"ai"`
	Model           string `json:"model"`
	Env             string `json:"env"`
	SessionName     string `json:"sessionName"`
	Link            string `json:"link"`
	SessionID       string `json:"sessionId"`
	Workroom        string `json:"workroom"`
	AdeWorkspace    string `json:"adeWorkspace"` // AI が動いている ADE のワークスペースの名前（MCP が clients/ade の部品に訊いて添える。分からなければ空）
	AiUi            string `json:"aiUi"`         // 利用者がその会話と話している AI の UI（MCP が clients の部品で決めて添える。分からなければ空。値は参加の要求のアクションが確かめる）
	Participant     string `json:"-"`
	Host            string `json:"-"` // AI のプログラムのプロセス id（MCP が X-Matomezu-Host で添える。送り先エッジに書く物。watch.go）
	HostSpace       string `json:"-"` // Host が通じる範囲の印（X-Matomezu-Host-Space）
	HostSession     string `json:"-"` // AI のプログラムが MCP を立てたときのセッション id（MCP が X-Matomezu-Host-Session で添える。送り先エッジに書く物。watch.go）
	SessionPid      string `json:"-"` // セッションと同じだけ生きるプロセスの id（MCP が X-Matomezu-Session-Pid で名乗る。退室の見張りの宛て）
	SessionPidSpace string `json:"-"` // そのプロセス id が通じる範囲の印（X-Matomezu-Session-Pid-Space）
}

// Joined は参加の頼みの結果。弾いたり断られたりしたら OK は false で、Reason と Detail に理由
type Joined struct {
	OK          bool   `json:"ok"`
	Participant string `json:"participant,omitempty"`
	Reason      string `json:"reason,omitempty"`
	Detail      string `json:"detail,omitempty"`
}

// records は参加者のレコードを要求が届いた順に返す
func (h *Hub) records() ([]participantRecord, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.participantsHeld()
}

// participantsHeld は records と同じ（h.mu を持って呼ぶ）
func (h *Hub) participantsHeld() ([]participantRecord, error) {
	raw := h.recordsOfRole("participants")
	records := make([]participantRecord, 0, len(raw))
	for _, body := range raw {
		var r participantRecord
		if err := json.Unmarshal(body, &r); err != nil {
			return nil, err
		}
		records = append(records, r)
	}
	slices.SortStableFunc(records, func(a, b participantRecord) int { return strings.Compare(a.RequestedAt, b.RequestedAt) })
	return records, nil
}

// joinedParticipants は、受け入れ済みの参加者の id の集まり
func (h *Hub) joinedParticipants() map[string]bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.joinedParticipantsHeld()
}

// joinedParticipantsHeld は joinedParticipants と同じ（h.mu を持って呼ぶ。読めなければ空）
func (h *Hub) joinedParticipantsHeld() map[string]bool {
	out, _ := h.readJoinedParticipantsHeld()
	return out
}

// readJoinedParticipantsHeld は、受け入れ済みの参加者の id の集まり。読めなければ err（空の集まりを「誰もいない」と取り違えない所が使う。h.mu を持って呼ぶ）
func (h *Hub) readJoinedParticipantsHeld() (map[string]bool, error) {
	out := map[string]bool{}
	records, err := h.participantsHeld()
	if err != nil {
		return out, err
	}
	for _, r := range records {
		if r.accepted() {
			out[r.ID] = true
		}
	}
	return out, nil
}

// workrooms はワークルームのレコードを返す
func (h *Hub) workrooms() ([]workroomRecord, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.workroomsHeld()
}

// workroomsHeld は workrooms と同じ（h.mu を持って呼ぶ）
func (h *Hub) workroomsHeld() ([]workroomRecord, error) {
	raw := h.recordsOfRole("workrooms")
	rooms := make([]workroomRecord, 0, len(raw))
	for _, body := range raw {
		var r workroomRecord
		if err := json.Unmarshal(body, &r); err != nil {
			return nil, err
		}
		rooms = append(rooms, r)
	}
	return rooms, nil
}

// roomName は、ワークルームの id の名前（無ければ空）
func roomName(rooms []workroomRecord, id string) string {
	for _, r := range rooms {
		if r.ID == id {
			return r.Name
		}
	}
	return ""
}

func (h *Hub) putParticipantNotes() error {
	body, err := json.Marshal(h.participantNotes)
	if err != nil {
		return err
	}
	return h.store.PutParticipantNotes(user, body)
}

// askedArgs は、参加の要求のアクションに渡す、頼んだ AI についての引数（画面で受け入れる道と、入り直しの link で入り直す道で同じにする）。
// ADE のワークスペース・望むワークルームの名前は、画面で受け入れる道だけが足す
func (req JoinRequest) askedArgs() map[string]any {
	args := map[string]any{"ai": req.AI, "model": req.Model, "env": req.Env}
	if req.Link != "" { // 参加の id で頼み直したときは無い（参加の要求は link を求めるので、空なら断られる）
		args["link"] = req.Link
	}
	if req.SessionName != "" {
		args["sessionName"] = req.SessionName
	}
	if req.AiUi != "" {
		args["aiUi"] = req.AiUi
	}
	return args
}

// requestArgs は、画面で受け入れる道で参加の要求のアクションに渡す引数: askedArgs に、ADE のワークスペース workspace と望むワークルームの名前 wanted（空なら渡さない）を足す。
// 名前は core の JOIN_ARG_NAMES の物だけ（テストが見張る）
func (req JoinRequest) requestArgs(workspace, wanted string) map[string]any {
	args := req.askedArgs()
	if workspace != "" {
		args["adeWorkspace"] = workspace
	}
	if wanted != "" {
		args["wantedName"] = wanted
	}
	return args
}

// adeWorkspaceMax は、参加の頼みが添える ADE のワークスペースの名前の、いちばん多い文字の数（web/src/plugins/base/participant/ai-ui.ts の ADE_WORKSPACE_MAX）。
// 参加のアクションも同じ数で断る。常駐は、ほかの参加者を変える前に断る
const adeWorkspaceMax = 120

// AIJoin は AI の参加の頼みを受ける。同じ link か参加の id の受け入れ済みの参加者が既にあれば、その参加者のまま答える。要求中なら断る（セッションが終わっていれば消して受ける）
func (h *Hub) AIJoin(req JoinRequest) (Joined, error) {
	workspace := strings.TrimSpace(req.AdeWorkspace)
	if utf8.RuneCountInString(workspace) > adeWorkspaceMax {
		return Joined{Reason: "bad-args", Detail: fmt.Sprintf("adeWorkspace must have at most %d characters", adeWorkspaceMax)}, nil
	}
	ids, err := h.engine.JoinActions()
	if err != nil {
		return Joined{}, err
	}
	if ids == nil {
		return Joined{Reason: "no-join", Detail: "no action is set up for joining"}, nil
	}
	h.joinMu.Lock()
	defer h.joinMu.Unlock()
	records, err := h.records()
	if err != nil {
		return Joined{}, err
	}
	left := false // セッションの終わった参加者を退室させた（要求中の参加者を消したときも）
	// 呼び出しの参加者が決まっていて、その参加者が受け入れ済みなら、その参加者のまま答える。決まっていなくても、同じ link の参加者があれば同じ。要求中なら断る
	for _, s := range records {
		if (req.Participant != "" && s.ID == req.Participant && s.sitting()) || (req.Link != "" && s.Link == req.Link) {
			if s.State == stateRequested {
				waiting, err := h.dropIfEnded(s)
				if err != nil || waiting {
					return alreadyRequested(s), err
				}
				left = true
				continue
			}
			h.noteSession(s.ID, req.SessionID)
			h.noteJoinHost(s.ID, req)
			if err := h.rejoinAsked(ids.Rejoin, s.ID, req); err != nil {
				return Joined{}, err
			}
			return Joined{OK: true, Participant: s.ID}, h.settleNotes()
		}
	}
	continuing := false // 頼まれた名前のワークルームに、生きていない参加者がいる（利用者が画面で引き継ぐかを選ぶ。同じセッション名でも「参加済み」にしない）
	roomID := ""        // 頼まれた名前のワークルームの id（無ければ空）
	occupant := ""      // 頼まれた名前のワークルームにいる、生きていない参加者の id
	if req.Workroom != "" {
		rooms, err := h.workrooms()
		if err != nil {
			return Joined{}, err
		}
		for _, room := range rooms {
			if room.Name != req.Workroom {
				continue
			}
			roomID = room.ID
			for _, s := range records {
				if s.State != stateJoined || s.Workroom != room.ID {
					continue
				}
				// 居座っている参加者が名乗った、セッションと同じだけ生きるプロセスが居なくなっていれば、そのセッションは終わっている。
				// 退室させずに生きていない参加者と同じに扱い、引き継ぐか新しく始めるかを利用者が画面で選ぶ（引き継げば、待たせていた物が移る。leavers.go）
				alive, err := h.alive(s.ID, time.Now())
				if err != nil {
					return Joined{}, err
				}
				h.recheckWakes() // 会話が終わったと今見たなら、鳥にもすぐ出す
				if alive {
					return Joined{Reason: "workroom-in-use", Detail: "workroom " + req.Workroom + " already has a participant who is alive (a person or AI joined it recently); do not ask again, tell the user in the chat. A participant who keeps its participant id continues without joining again"}, nil
				}
				continuing = true
				occupant = s.ID
			}
		}
	}
	// 退室のアクションは参加者の表（とほかのレコード）を変えたので、読み直す（退室した参加者を「参加済み」と答えない）
	if left {
		if records, err = h.records(); err != nil {
			return Joined{}, err
		}
	}
	// 開発用: 前もって承認した入り直しの link で、そのワークルームの続きを頼んだら、画面を通さずに受け入れる（rejoin_pass.go）
	if done, ok, err := h.joinByPass(req, ids, roomID, occupant); ok || err != nil {
		return done, err
	}
	wanted := req.Workroom // 続きを頼むワークルームの名前（同じセッション名の、会話の終わった参加者のワークルームのときもある）
	if !continuing && req.Participant == "" && req.SessionName != "" {
		for _, s := range records {
			if !s.sitting() || s.AI != req.AI || s.Env != req.Env || s.SessionName != req.SessionName {
				continue
			}
			if s.State != stateRequested {
				// 同じセッション名の参加者の会話が終わっていれば（チャットスレッドが分からない AI のプログラムで、会話を切り替えて join し直したときなど）、
				// 退室させずに、その参加者のワークルームの続きの要求にする（利用者が画面で引き継ぐか新しく始めるかを選ぶ）。
				// 「参加済み」と答えると、頼んだ会話は参加の id を受け取れず、前の参加者も使えないまま止まる
				if h.wakeState(s.ID) == engine.WakeEnded {
					h.recheckWakes()
					rooms, err := h.workrooms()
					if err != nil {
						return Joined{}, err
					}
					wanted = roomName(rooms, s.Workroom)
					continue
				}
				return alreadyJoined(s), nil
			}
			if waiting, err := h.dropIfEnded(s); err != nil || waiting {
				return alreadyRequested(s), err
			}
		}
	}
	made, err := h.performAs(ids.Participant, req.requestArgs(workspace, wanted))
	if err != nil || !made.OK {
		return refused(made), err
	}
	var result struct {
		Participant string `json:"participant"`
	}
	if err := json.Unmarshal(made.Result, &result); err != nil {
		return Joined{}, err
	}
	h.noteSession(result.Participant, req.SessionID)
	h.noteJoinHost(result.Participant, req)
	return Joined{OK: true, Participant: result.Participant}, h.settleNotes()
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

// dropIfEnded は、要求中の参加者 s のセッションが終わっていれば、知らせずに消す（セッションが終わったときに行うアクションで）。waiting は、消さずに答えを待っているか
func (h *Hub) dropIfEnded(s participantRecord) (waiting bool, err error) {
	if !h.sessionEnded(s.ID) {
		return true, nil
	}
	return false, h.leaveEnded(s.ID)
}

func alreadyRequested(s participantRecord) Joined {
	return Joined{Reason: "already-requested", Detail: "your request to join (participant " + s.ID + ") is waiting for the user's answer on the matomezu screen; do not ask again, ask the user to answer it"}
}

func alreadyJoined(s participantRecord) Joined {
	return Joined{Reason: "already-participating", Detail: "participant " + s.ID + " is already " + s.State + " (use it as it is)"}
}

func refused(p Performed) Joined {
	return Joined{Reason: p.Reason, Detail: p.Detail}
}

// performAs は AI としてアクション action を行う
func (h *Hub) performAs(action string, args map[string]any) (Performed, error) {
	b, err := json.Marshal(args)
	if err != nil {
		return Performed{}, err
	}
	p := performOne(action, b, nil)
	p.By = "ai"
	return h.Perform(p)
}

func (o Options) aiJoin(w http.ResponseWriter, r *http.Request) {
	var req JoinRequest
	if !readJSON(w, r, &req) {
		return
	}
	req.Participant = participantOf(r)
	req.Host = r.Header.Get(aiwire.HostHeader)
	req.HostSpace = r.Header.Get(aiwire.HostSpaceHeader)
	req.HostSession = r.Header.Get(aiwire.HostSessionHeader)
	req.SessionPid = r.Header.Get(aiwire.SessionPidHeader)
	req.SessionPidSpace = r.Header.Get(aiwire.SessionPidSpaceHeader)
	done, err := o.Hub.AIJoin(req)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, done)
}

// showRefusal は、参加者 id の AI が show を頼んだときの断りの理由と文（参加が確定してワークルームに入っている AI なら、どちらも空）。
// プラグインが断る（ワークフローの守りなど）なら、理由 mail-instead と、そのプラグインの文
func (h *Hub) showRefusal(id string) (reason, detail string, err error) {
	if reason, detail := h.workroomRefusal(id,
		"only an AI whose request to join was accepted shows books on the user's screen (call join first)"); reason != "" {
		return reason, detail, nil
	}
	h.mu.Lock()
	room := h.actorOfParticipantHeld(id).Workroom
	h.mu.Unlock()
	text, plugin, err := h.engine.WorkroomShowRefusal(room, hubSource{h})
	if err != nil || text == "" {
		return "", "", err
	}
	return "mail-instead", pluginHostLine(plugin, text), nil
}

// assetRefusal は、参加者 id の AI が画像を置こうとしたときの断りの理由と文（参加が確定してワークルームに入っている AI なら、どちらも空）
func (h *Hub) assetRefusal(id string) (reason, detail string) {
	return h.workroomRefusal(id,
		"only an AI whose request to join was accepted puts images in matomezu (call join first)")
}

// workroomRefusal は、参加者 id の AI がワークルームに入っていなければ、その断りの理由 not-joined と文 notJoined
func (h *Hub) workroomRefusal(id, notJoined string) (reason, detail string) {
	h.mu.Lock()
	actor := h.actorOfParticipantHeld(id)
	h.mu.Unlock()
	if actor.Workroom == "" {
		return "not-joined", notJoined
	}
	return "", ""
}
