package server

// AI のコンテキストの量の知らせ: AI のフック（Claude Code の PostToolUse など）が、会話のセッションの今のコンテキストの量と、
// AI の側の上限（自動で縮める所、無ければモデルの上限）を常駐に知らせる。そのセッション id が結ばれた参加者の記録に書いて置き場所に残し
// （常駐を起動し直しても、手の止まった AI の棒が消えない）、参加者の様子（participant-live と /api/data）に載せる。
// まだ誰にも結ばれていなければ、セッション id ごとにメモリで覚えておき、結ばれたときに参加者の記録へ移す（model.go と同じ）。
// 読めないと知らされたら消す（棒を出さない）。値が変わったときと、参加者にそのセッションが結ばれた・結び直されたときに窓に知らせ、同じ値なら知らせない。
// host が添えてあれば、先に、同じ AI のプログラムのプロセス id の参加者にそのセッション id を結び直す（model.go と同じ）。
//
//	POST /api/ai/context-use  {"sessionId", "host", "contextUse": {"used", "aiScale"} か "unknown"（無ければ量は知らせていない）, "event", "tool"}  {} を返す。
//	event は、ツールを使い終えた（"tool-used"）・ターンが終わった（"turn-ended"）・利用者にツールの許可を求めた（"permission-asked"）フックの知らせ（停滞を決めるのに使う。stall.go）。
//	"tool-used" なら結ばれた参加者を呼ばれたとして数え（ツールを使う AI は動いている）、"permission-asked" なら許可を求めている印をツールごとに立て、
//	"tool-used" はそのツールの印を、"turn-ended" は全部を下ろす。tool は、ツールを使い終えた・許可を求めたフックの、ツールの鍵（同じツールなら同じ）
//	"tool-used" と "turn-ended" には、分かれば、モデルの effort（high など。空は effort の無いモデル）を添える（添えなければ変えない）。
//	サブエージェントの中のフックは、量を添えずに "tool-used" か "permission-asked" だけを知らせる。
//	"tool-used" には、サブエージェントの中のフックなら subagent（真）を添える。"turn-ended" には、最後に使ったツールの呼び出しの id の並び lastTools を添える（読めなければ添えない。tool_denial.go）
//	"turn-ended" には、フックがAI のプログラムが動くディレクトリの git から読んだ branch {"branch", "head", "only"} を添える（読めなければ添えない。マージ催促に使う。stall.go の mergeNudgeLocked）。
//	同じディレクトリの worktree の値 worktree {"local", "cross"} も添える（読めなければ添えない。worktree 重複通知の居る所。worktree.go）

import (
	"encoding/json"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"net/http"
	"time"
)

// noContextUse は、量か上限が分からない（知らされていない・読めないと知らされた）ときの値
var noContextUse = aiwire.ContextUse{}

// heardContext は、誰にも結ばれていないセッションについて、フックが知らせたコンテキストの量と、知らせた時点
type heardContext struct {
	use aiwire.ContextUse
	at  time.Time
}

const (
	// heardContextsMax は、覚えておく、誰にも結ばれていないセッションのコンテキストの量の数の上限（超えたら知らせた時点の古いものから捨てる）
	heardContextsMax = 256
	// heardContextKeep は、誰にも結ばれていないセッションのコンテキストの量を、知らされないまま覚えておく長さ
	heardContextKeep = 24 * time.Hour
)

// contextOfLocked は、セッション sessionID の今のコンテキストの量（誰にも結ばれていないうちに覚えた物か、結ばれた参加者の記録の物。
// 分からなければ noContextUse。h.mu を持って呼ぶ）
func (h *Hub) contextOfLocked(sessionID string) aiwire.ContextUse {
	if sessionID == "" {
		return noContextUse
	}
	if c, ok := h.heardContexts.get(sessionID); ok {
		return c.use
	}
	for _, n := range h.participantNotes {
		if n.SessionID == sessionID && n.ContextUse != noContextUse {
			return n.ContextUse
		}
	}
	return noContextUse
}

// calledByToolLocked は、ツールを使い終えた・許可の問いに利用者が答えた知らせが来た参加者 id（受け入れ済みで準備中でない物だけ）を、時点 now に呼ばれたとして数え、
// 停滞を知らせた覚えを消す（stall.go）。最後に呼ばれた時刻を窓に知らせ直したら true（h.mu を持って呼ぶ）。
// ツールを使う AI は動いているので、matomezu の MCP 公開ツールを呼ばない作業の間も、生きていて停滞していないとする
func (h *Hub) calledByToolLocked(records []participantRecord, id string, now time.Time) bool {
	n := h.participantNotes[id]
	accepted := false
	for _, r := range records {
		if r.ID == id {
			accepted = r.accepted()
		}
	}
	if !accepted || !n.ready() {
		return false
	}
	announced := h.noteCalledLocked(id, now)
	h.stallMovedLocked(id, true)
	h.inTurnLocked(id, true)
	return announced
}

// HeardContextUse は、セッション sessionID の今のコンテキストの量が use（分からなければ noContextUse）だと、時点 now にフックが知らせたことを受ける。
// そのセッションが結ばれた参加者の記録を書き換え（値が変わったときだけ窓に知らせて置き場所に書く）、誰にも結ばれていなければ覚えておく。
// sessionID が空なら何もしない
func (h *Hub) HeardContextUse(sessionID string, p aiProgram, use aiwire.ContextUse, now time.Time) error {
	return h.heardHook(sessionID, p, func(records []participantRecord, ids []string) bool {
		changed := false
		for _, id := range ids {
			n := h.participantNotes[id]
			if n.ContextUse != use {
				n.ContextUse = use
				h.participantNotes[id] = n
				h.announceLive(id)
				changed = true
			}
		}
		if len(ids) == 0 {
			h.rememberContext(sessionID, use, now)
		}
		return changed
	})
}

// HeardEffort は、セッション sessionID の今の effort が effort（空は effort の無いモデル）だと、フックが知らせたことを受ける。
// 誰にも結ばれていなければ何もしない（次のツールの使用で届く）
func (h *Hub) HeardEffort(sessionID string, p aiProgram, effort string) error {
	return h.heardHook(sessionID, p, func(_ []participantRecord, ids []string) bool {
		changed := false
		for _, id := range ids {
			n := h.participantNotes[id]
			if n.Effort != effort {
				n.Effort = effort
				h.participantNotes[id] = n
				h.announceLive(id)
				changed = true
			}
		}
		return changed
	})
}

// hookTool は、フックの知らせに添えられたツールの事
type hookTool struct {
	key      string   // ツールの鍵（ツールの知らせでなければ空）
	subagent bool     // サブエージェントの中のフックか
	last     []string // ターンの終わりの、最後に使ったツールの呼び出しの id の並び（読めない部品は空）
}

// HeardHookEvent は、セッション sessionID のフックが時点 now に知らせた event（aiwire.EventToolUsed など）を受け、結ばれた参加者の停滞の様子を変える（heardEventLocked）。
// sessionID が空・誰にも結ばれていなければ何もしない
func (h *Hub) HeardHookEvent(sessionID string, p aiProgram, event string, tool hookTool, now time.Time) error {
	return h.heardHook(sessionID, p, func(records []participantRecord, ids []string) bool {
		changed := false
		for _, id := range ids {
			if h.heardEventLocked(records, id, event, tool, now) {
				changed = true
			}
		}
		return changed
	})
}

// heardHook は、セッション sessionID のフックの知らせを受ける共通の所: 同じ AI のプログラムの参加者にセッションを結び直し、
// h.mu を持って、そのセッションが結ばれた参加者 ids に apply を当てる。結び直したか apply が true なら参加者の記録を置き場所に書く（sessionID が空なら何もしない）
func (h *Hub) heardHook(sessionID string, p aiProgram, apply func(records []participantRecord, ids []string) bool) error {
	if sessionID == "" {
		return nil
	}
	records, err := h.records()
	if err != nil {
		return err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	changed := h.rebindByHost(records, sessionID, p)
	changed = h.followHosts(records, sessionID, p) || changed
	var ids []string
	for id, n := range h.participantNotes {
		if n.SessionID == sessionID {
			ids = append(ids, id)
		}
	}
	if apply(records, ids) {
		changed = true
	}
	if !changed {
		return nil
	}
	return h.putParticipantNotes()
}

// rememberContext は、誰にも結ばれていないセッション sessionID のコンテキストの量を覚える（noContextUse なら忘れる）。
// 古くなったものを捨て、上限を超えたら知らせた時点の古いものから捨てる（h.mu を持って呼ぶ）
func (h *Hub) rememberContext(sessionID string, use aiwire.ContextUse, now time.Time) {
	if use == noContextUse {
		h.heardContexts.forget(sessionID)
		return
	}
	h.heardContexts.forgetIf(func(_ string, c heardContext) bool { return now.Sub(c.at) > heardContextKeep })
	h.heardContexts.keep(sessionID, heardContext{use: use, at: now}, heardContextsMax)
}

// readContextUse は、POST /api/ai/context-use の contextUse を読む（"unknown" か、量か上限が正でない物は noContextUse。形に合わなければ ok が偽）
func readContextUse(raw json.RawMessage) (aiwire.ContextUse, bool) {
	var word string
	if json.Unmarshal(raw, &word) == nil {
		return noContextUse, word == aiwire.ContextUnknown
	}
	var use aiwire.ContextUse
	if json.Unmarshal(raw, &use) != nil {
		return noContextUse, false
	}
	if use.Used < 0 || use.AIScale <= 0 {
		return noContextUse, true
	}
	return use, true
}

// heardEventLocked は、参加者 id のセッションのフックが知らせた event（ツールの事は tool）に応じて、停滞の様子を変える。ターンが終わったなら、失敗した知らせも流し直す
// （呼ばれたとして数え、最後に呼ばれた時刻を窓に知らせ直したら true。h.mu を持って呼ぶ）
func (h *Hub) heardEventLocked(records []participantRecord, id, event string, tool hookTool, now time.Time) bool {
	switch event {
	case aiwire.EventToolUsed:
		if tool.key != "" {
			h.permissionAnsweredLocked(id, tool.key)
		}
		if !tool.subagent {
			h.deniedMovedLocked(id)
		}
		return h.calledByToolLocked(records, id, now)
	case aiwire.EventTurnEnded:
		h.permissionAnsweredLocked(id, "")
		h.noteUnreadWakesHeld(id)
		h.turnEndedOnLocked(id, tool.last)
		h.inTurnLocked(id, false)
		h.retryWakesHeld(id)
	case aiwire.EventPermissionAsked:
		h.permissionAskedLocked(id, tool.key)
	case aiwire.EventPermissionAnswered:
		// 許可を求めている問いが 1 つも無ければ何もしない（問いの無いときの割り込みなど。呼ばれたとは数えず、停滞を知らせた覚えも消さない）。
		// 利用者が答えたので、AI はまた動く（許したツールが長く動いても、断られてほかの事をしても）: 呼ばれたとして数える。長く待たせた問いに答えた直後に、
		// 最後に呼ばれてからの時間で停滞にしないため。鍵が許可を求めたどのツールとも合わなければ、どの印も下ろさない（並んだ別の問いの印を残す。
		// その問いはツールを使い終えた・ターンが終わったときに下りる）。どの問いか分からない部品は、鍵を空で送る（全部を下ろす）
		if !h.askingPermissionLocked(id) {
			return false
		}
		if _, asked := h.stalls[id].askingTools[tool.key]; tool.key == "" || asked {
			h.permissionAnsweredLocked(id, tool.key)
		}
		return h.calledByToolLocked(records, id, now)
	}
	return false
}

// aiContextUse は、AI のフックが知らせたセッションのコンテキストの量を受ける（{"sessionId", "host", "hostSpace", "contextUse", "event"}）
func (o Options) aiContextUse(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SessionID  string             `json:"sessionId"`
		Host       string             `json:"host"`
		HostSpace  string             `json:"hostSpace"` // host が通じるプロセス id の範囲の印
		ContextUse json.RawMessage    `json:"contextUse"`
		Effort     *string            `json:"effort"`        // ツールを使い終えた・ターンが終わったフックが読んだ、モデルの effort（無ければ変えない。空は effort の無いモデル）
		Tool       string             `json:"tool"`          // ツールを使い終えた・許可を求めた・許可の問いに答えた知らせの、ツールの鍵（許可を求めたツールと、使い終えた・答えたツールを突き合わせる。どの問いか分からない答えは空）
		Event      string             `json:"event"`         // ツールを使い終えた・ターンが終わった・利用者にツールの許可を求めた・利用者が許可の問いに答えた知らせ（aiwire.EventToolUsed など）
		Checks     bool               `json:"checksReplies"` // このセッションのフックは、呼び出しの返事に載せた知らせが AI に渡ったかを、ターンの終わりに確かめる（replied.go）
		Subagent   bool               `json:"subagent"`      // サブエージェントの中のフックの知らせ
		LastTools  []string           `json:"lastTools"`     // ターンが終わったフックが会話の記録から読んだ、最後に使ったツールの呼び出しの id の並び（断られて止まったかを見分ける。tool_denial.go）
		Branch     *aiwire.TurnBranch `json:"branch"`        // ターンが終わったフックが読んだ、AI のプログラムが動くディレクトリの git のブランチ（読めなければ無い）
		Worktree   *aiwire.Worktree   `json:"worktree"`      // ターンが終わったフックが読んだ、同じディレクトリの worktree の値（読めなければ無い）
	}
	if !readJSON(w, r, &req) {
		return
	}
	p := aiProgram{req.Host, req.HostSpace}
	o.Hub.NoteLaterSession(req.SessionID, p)
	switch req.Event {
	case "", aiwire.EventToolUsed, aiwire.EventTurnEnded, aiwire.EventPermissionAsked, aiwire.EventPermissionAnswered:
	default:
		http.Error(w, "event is not one of \"tool-used\", \"turn-ended\", \"permission-asked\" and \"permission-answered\"", http.StatusBadRequest)
		return
	}
	var use aiwire.ContextUse
	if len(req.ContextUse) > 0 {
		var ok bool
		if use, ok = readContextUse(req.ContextUse); !ok {
			http.Error(w, "contextUse is neither {used, aiScale} nor \"unknown\"", http.StatusBadRequest)
			return
		}
	}
	now := time.Now()
	if len(req.ContextUse) > 0 {
		if err := o.Hub.HeardContextUse(req.SessionID, p, use, now); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}
	if req.Effort != nil {
		if err := o.Hub.HeardEffort(req.SessionID, p, *req.Effort); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}
	if err := o.Hub.HeardHookEvent(req.SessionID, p, req.Event, hookTool{req.Tool, req.Subagent, req.LastTools}, now); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if req.Checks {
		o.Hub.HeardChecksReplies(req.SessionID)
	}
	if req.Event == aiwire.EventTurnEnded && req.Worktree != nil {
		if err := o.Hub.HeardWorktreeAt(req.SessionID, p, *req.Worktree); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}
	if req.Event == aiwire.EventTurnEnded && req.Branch != nil {
		if err := o.Hub.HeardTurnBranch(req.SessionID, p, *req.Branch); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}
	writeJSON(w, map[string]any{})
}
