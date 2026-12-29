package hub

// 許可待ちの定期監視:
//  1. product.v1.ConversationService/GetConversation（公式組み込みスキル記載）で state.runState を読み、RUN_STATE_IDLE の会話はステップを読まない
//  2. RUN_STATE_IDLE 以外の会話だけ exa.language_server_pb.LanguageServerService/GetCascadeTrajectorySteps（非公開の口、stepOffset 付き）を読み、
//     status == "CORTEX_STEP_STATUS_WAITING" かつ requestedInteraction.permission が存在するステップを許可待ちと見る
//
// 非公開の口が Antigravity の更新などで壊れたときは、エラーを返さず印を出さないだけにする（すでに立っていた印は下ろし、連続失敗時はバックオフする）

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"sync"
	"time"
)

const (
	// DefaultInterval は、参加中の会話を見に行く既定の間隔
	DefaultInterval = 2 * time.Second
	// DefaultMaxBackoff は、連続失敗時に延ばす間隔の上限
	DefaultMaxBackoff = 30 * time.Second

	stepStatusWaiting   = "CORTEX_STEP_STATUS_WAITING"
	stepStatusRunning   = "CORTEX_STEP_STATUS_RUNNING"
	stepStatusDone      = "CORTEX_STEP_STATUS_DONE"
	stepStatusError     = "CORTEX_STEP_STATUS_ERROR"
	stepStatusCanceled  = "CORTEX_STEP_STATUS_CANCELED"
	stepStatusCancelled = "CORTEX_STEP_STATUS_CANCELLED"
)

// Config は、Watcher の設定
type Config struct {
	Address    string        // ANTIGRAVITY_LS_ADDRESS（host:port。loopback のみ許可）
	Token      string        // ANTIGRAVITY_CSRF_TOKEN（ログやエラー文に一切出さない）
	HubVersion string        // ANTIGRAVITY_LS_VERSION（診断用）
	Interval   time.Duration // ポーリング間隔（0 なら DefaultInterval）
	MaxBackoff time.Duration // 連続失敗時の最大間隔（0 なら DefaultMaxBackoff）
	Client     *http.Client  // nil なら DefaultHTTPTimeout のクライアントを使う
	Now        func() time.Time

	// OnAsked は、会話 session でツール鍵 tool の許可待ちを新しく見つけたときに呼ばれ、常駐に伝える。失敗を返すと、次の見回りでまた呼ばれる
	OnAsked func(session, tool string) error
	// OnAnswered は、会話 session で許可待ちが解けたときに呼ばれ、常駐に伝える（tool が空なら全部を解く）。失敗を返すと、次の見回りでまた呼ばれる
	OnAnswered func(session, tool string) error
	// OnTellError は、会話 session の OnAsked か OnAnswered が失敗し始めたときに 1 度と、そのあとまた伝えられたとき（err が nil）に 1 度呼ばれる
	OnTellError func(session string, err error)
	// OnHubError は、ハブ全体の失敗（同じ読み口を、最後に呼んだとき読めた会話が 1 つも無い）が始まった・原因が変わったときに 1 度だけ呼ばれる（1 会話の 404 では呼ばない）
	OnHubError func(HubError)
	// OnSessionError は、ほかの会話では読める口を、会話 session だけ読めなくなった・原因が変わったときに 1 度だけ呼ばれる（404 では呼ばない）
	OnSessionError func(session string, err HubError)
	// OnHubRecovered は、ハブ全体の失敗から回復したときに 1 度だけ呼ばれる
	OnHubRecovered func()
}

// Watcher は、参加中の会話の許可待ちを定期に見張る
type Watcher struct {
	cfg Config
	rpc Client
	now func() time.Time

	mu       sync.Mutex
	sessions map[string]*sessionState // 監視対象の会話 id → 状態
	hubErr   *HubError                // 直近のハブ全体の失敗（正常なら nil）
	hubDelay time.Duration            // 次のハブ全体の再試行までの待ち
	hubNext  time.Time                // ハブ全体のバックオフ期限
	resets   int                      // ResetReported を呼ばれた回数
	wake     chan struct{}            // 対象更新・再送要求の合図
}

type sessionState struct {
	offset    int             // 次に GetCascadeTrajectorySteps に渡す stepOffset
	asking    map[string]bool // 常駐に許可待ちの印があるかもしれないツール鍵 → 今の常駐に伝わったと分かっているか
	clearing  bool            // 許可待ちの印を全部下ろすと、まだ常駐に伝わっていないか
	tellFails bool            // 常駐に伝えるのが失敗し続けているか（OnTellError で知らせた）
	reads     map[string]bool // 読み口（RPC のパス）→ この会話で最後に呼んだとき、正しい答えが返ったか
	failDelay time.Duration   // 1 会話だけの失敗（404 等）のバックオフ
	nextTry   time.Time       // その会話の次の試行時刻
	told      *HubError       // OnSessionError で知らせた失敗（読めているなら nil）
}

// New は、設定 cfg で Watcher を作る
func New(cfg Config) *Watcher {
	if cfg.Interval <= 0 {
		cfg.Interval = DefaultInterval
	}
	if cfg.MaxBackoff <= 0 {
		cfg.MaxBackoff = DefaultMaxBackoff
	}
	if cfg.MaxBackoff < cfg.Interval {
		cfg.MaxBackoff = cfg.Interval
	}
	client := cfg.Client
	if client == nil {
		client = &http.Client{Timeout: DefaultHTTPTimeout}
	}
	now := cfg.Now
	if now == nil {
		now = time.Now
	}
	return &Watcher{
		cfg: cfg,
		rpc: Client{
			Address:    cfg.Address,
			Token:      cfg.Token,
			HubVersion: cfg.HubVersion,
			HTTP:       client,
		},
		now:      now,
		sessions: map[string]*sessionState{},
		wake:     make(chan struct{}, 1),
	}
}

// SetSessions は、監視する参加中の会話 id 一覧を置き換える。外れた会話の stepOffset と許可待ち状態は破棄する
func (w *Watcher) SetSessions(ids []string) {
	keep := make(map[string]bool, len(ids))
	for _, id := range ids {
		if id != "" {
			keep[id] = true
		}
	}
	w.mu.Lock()
	changed := false
	for id := range w.sessions {
		if !keep[id] {
			delete(w.sessions, id)
			changed = true
		}
	}
	for id := range keep {
		if _, ok := w.sessions[id]; !ok {
			w.sessions[id] = &sessionState{asking: map[string]bool{}, reads: map[string]bool{}}
			changed = true
		}
	}
	w.mu.Unlock()
	if changed {
		w.signal()
	}
}

// ResetReported は、常駐に伝えた許可待ちを、伝わったか分からない物に戻す（stepOffset は保つ）。
// watch がつなぎ直したときに呼び、今も待つ許可待ちと、つなぎが切れている間に解けた許可待ちを送り直す（常駐は再起動していないこともある）
func (w *Watcher) ResetReported() {
	w.mu.Lock()
	w.resets++
	for _, st := range w.sessions {
		for k := range st.asking {
			st.asking[k] = false
		}
	}
	w.mu.Unlock()
	w.signal()
}

func (w *Watcher) signal() {
	select {
	case w.wake <- struct{}{}:
	default:
	}
}

// Run は、ctx が終わるまで監視対象の各会話を定期に確認する
func (w *Watcher) Run(ctx context.Context) {
	ticker := time.NewTicker(w.cfg.Interval)
	defer ticker.Stop()
	for {
		w.PollOnce(ctx)
		select {
		case <-ctx.Done():
			return
		case <-w.wake:
		case <-ticker.C:
		}
	}
}

// PollOnce は、監視対象の各会話を 1 回確認する（参加中の会話が 0 件ならハブに通信しない）
func (w *Watcher) PollOnce(ctx context.Context) {
	now := w.now()
	w.mu.Lock()
	var unsent []string
	for id, st := range w.sessions {
		if st.clearing {
			unsent = append(unsent, id)
		}
	}
	w.mu.Unlock()
	// 常駐へ送り直すだけなので、ハブを読む間を空けていても待たない
	w.tellClears(unsent)
	w.mu.Lock()
	if len(w.sessions) == 0 {
		w.mu.Unlock()
		return
	}
	if !w.hubNext.IsZero() && now.Before(w.hubNext) {
		w.mu.Unlock()
		return
	}
	ids := make([]string, 0, len(w.sessions))
	for id := range w.sessions {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	w.mu.Unlock()

	if !IsLoopbackAddress(w.cfg.Address) {
		w.handleHubError(HubError{
			HubVersion: w.cfg.HubVersion,
			Endpoint:   getConversationPath,
			Kind:       "non-loopback",
			Detail:     "refused to send token to non-loopback address",
		})
		return
	}

	var failed []sessionFailure
	for _, id := range ids {
		if ctx.Err() != nil {
			return
		}
		w.mu.Lock()
		st, ok := w.sessions[id]
		if !ok || (!st.nextTry.IsZero() && now.Before(st.nextTry)) {
			w.mu.Unlock()
			continue
		}
		offset := st.offset
		w.mu.Unlock()

		if err := w.pollSession(ctx, id, offset, now); err != nil {
			if ctx.Err() != nil {
				return
			}
			w.noteRead(id, err.Endpoint, false)
			w.pauseSession(id, now)
			failed = append(failed, sessionFailure{id, *err})
		}
	}
	w.settleFailures(failed)
}

// sessionFailure は、1 回の見回りで会話 id を読めなかった失敗
type sessionFailure struct {
	id  string
	err HubError
}

// pollSession は、会話 id の許可待ちを offset 番目のステップから確認する。読めなければその失敗を返す（会話が無ければ間を空けて nil）
func (w *Watcher) pollSession(ctx context.Context, id string, offset int, now time.Time) *HubError {
	conv, notFound, hubErr := w.rpc.GetConversation(ctx, id)
	if hubErr != nil {
		return hubErr
	}
	w.noteRead(id, getConversationPath, true)
	if notFound {
		w.pauseSession(id, now)
		return nil
	}
	if conv.RunState == runStateIdle {
		w.clearSessionBackoff(id)
		w.syncAsking(id, nil)
		return nil
	}

	steps, notFound, hubErr := w.rpc.getSteps(ctx, DefaultHTTPTimeout, id, offset)
	if hubErr != nil {
		return hubErr
	}
	if notFound {
		w.noteRead(id, getStepsPath, true)
		w.pauseSession(id, now)
		return nil
	}
	newOffset, waitingKeys, invalid := inspectSteps(offset, steps)
	if invalid {
		return &HubError{
			HubVersion: w.cfg.HubVersion,
			Endpoint:   getStepsPath,
			Kind:       "unexpected-step",
			Detail:     "step missing status field",
		}
	}
	w.noteRead(id, getStepsPath, true)
	w.clearSessionBackoff(id)
	w.updateOffset(id, newOffset)
	w.syncAsking(id, waitingKeys)
	return nil
}

// noteRead は、会話 id で読み口 endpoint を呼び、正しい答えが返ったか ok を覚える
func (w *Watcher) noteRead(id, endpoint string, ok bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if st, found := w.sessions[id]; found {
		st.reads[endpoint] = ok
	}
}

// readable は、読み口 endpoint を最後に呼んだとき読めた会話が 1 つでもあるか（今は入力を待っていて、もう呼んでいない会話も数える。w.mu を持って呼ぶ）
func (w *Watcher) readable(endpoint string) bool {
	for _, st := range w.sessions {
		if st.reads[endpoint] {
			return true
		}
	}
	return false
}

// settleFailures は、1 回の見回りの失敗 failed を、ハブ全体の失敗（その読み口をどの会話でも読めていない）と、その会話だけの失敗に分けて知らせる
func (w *Watcher) settleFailures(failed []sessionFailure) {
	var hubErr *HubError
	var tell []sessionFailure
	w.mu.Lock()
	for _, f := range failed {
		if !w.readable(f.err.Endpoint) {
			hubErr = &f.err
			break
		}
		if st, ok := w.sessions[f.id]; ok && (st.told == nil || !st.told.same(f.err)) {
			st.told = &f.err
			tell = append(tell, f)
		}
	}
	w.mu.Unlock()
	if w.cfg.OnSessionError != nil {
		for _, f := range tell {
			w.cfg.OnSessionError(f.id, f.err)
		}
	}
	if hubErr != nil {
		w.handleHubError(*hubErr)
		return
	}
	w.handleHubReadable()
}

func (w *Watcher) updateOffset(id string, newOffset int) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if st, ok := w.sessions[id]; ok && newOffset > st.offset {
		st.offset = newOffset
	}
}

func (w *Watcher) clearSessionBackoff(id string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if st, ok := w.sessions[id]; ok {
		st.failDelay = 0
		st.nextTry = time.Time{}
		st.told = nil
	}
}

// pauseSession は、読めなかった会話 id の許可待ちの印を下ろし、次に読むまでの間を空ける
func (w *Watcher) pauseSession(id string, now time.Time) {
	var toClear []string
	w.mu.Lock()
	if st, ok := w.sessions[id]; ok {
		if st.startClearing() {
			toClear = append(toClear, id)
		}
		st.failDelay = nextBackoff(st.failDelay, w.cfg.Interval, w.cfg.MaxBackoff)
		st.nextTry = now.Add(st.failDelay)
	}
	w.mu.Unlock()
	w.tellClears(toClear)
}

// startClearing は、許可待ちの印があれば、全部下ろすと常駐に伝えることにする。新しくそうしたかを返す（w.mu を持って呼ぶ）
func (st *sessionState) startClearing() bool {
	if st.clearing || len(st.asking) == 0 {
		return false
	}
	st.clearing = true
	return true
}

func (w *Watcher) handleHubError(err HubError) {
	now := w.now()
	var toClear []string
	var notify *HubError
	w.mu.Lock()
	for id, st := range w.sessions {
		if st.startClearing() {
			toClear = append(toClear, id)
		}
	}
	w.hubDelay = nextBackoff(w.hubDelay, w.cfg.Interval, w.cfg.MaxBackoff)
	w.hubNext = now.Add(w.hubDelay)
	if w.hubErr == nil || !w.hubErr.same(err) {
		cp := err
		w.hubErr = &cp
		notify = &cp
	}
	w.mu.Unlock()

	w.tellClears(toClear)
	if notify != nil && w.cfg.OnHubError != nil {
		w.cfg.OnHubError(*notify)
	}
}

// handleHubReadable は、ハブ全体の失敗が無かった見回りのあと、ハブ全体の間を空けるのをやめる。失敗を知らせていて、その読み口をまた読めていれば、直ったと知らせる
func (w *Watcher) handleHubReadable() {
	recovered := false
	w.mu.Lock()
	if w.hubErr != nil && w.readable(w.hubErr.Endpoint) {
		w.hubErr = nil
		recovered = true
	}
	w.hubDelay = 0
	w.hubNext = time.Time{}
	w.mu.Unlock()
	if recovered && w.cfg.OnHubRecovered != nil {
		w.cfg.OnHubRecovered()
	}
}

// tellClears は、会話 ids の許可待ちの印を全部下ろすと常駐に伝える。伝わらなければ次の見回りでまた伝える
func (w *Watcher) tellClears(ids []string) {
	slices.Sort(ids)
	for _, id := range ids {
		w.tell(id, "", w.cfg.OnAnswered, func(st *sessionState, _ bool) {
			st.asking = map[string]bool{}
			st.clearing = false
		})
	}
}

// syncAsking は、会話 id で今見えている許可待ち鍵 waitingKeys と、常駐に伝わった許可待ちの差分だけ OnAsked / OnAnswered を呼ぶ。
// 印を全部下ろすとまだ伝わっていない会話では呼ばない（あとから届くその知らせが、新しい印も下ろすため）
func (w *Watcher) syncAsking(id string, waitingKeys []string) {
	current := make(map[string]bool, len(waitingKeys))
	for _, k := range waitingKeys {
		current[k] = true
	}
	var added, removed []string
	w.mu.Lock()
	st, ok := w.sessions[id]
	if !ok || st.clearing {
		w.mu.Unlock()
		return
	}
	for k := range current {
		if !st.asking[k] {
			// 失敗と分かっても届いていることがある（答えだけが落ちたとき）ので、解けたら下ろす知らせを送るよう、送る前に載せる
			st.asking[k] = false
			added = append(added, k)
		}
	}
	for k := range st.asking {
		if !current[k] {
			removed = append(removed, k)
		}
	}
	w.mu.Unlock()

	slices.Sort(added)
	slices.Sort(removed)
	for _, k := range added {
		w.tell(id, k, w.cfg.OnAsked, func(st *sessionState, sameResident bool) { st.asking[k] = sameResident })
	}
	for _, k := range removed {
		w.tell(id, k, w.cfg.OnAnswered, func(st *sessionState, _ bool) { delete(st.asking, k) })
	}
}

// tell は、会話 id のツール鍵 tool の知らせを send（nil なら何もしない）で常駐に伝え、伝わったら took で覚える。失敗し始めと、また伝わったことを OnTellError で知らせる。
// took の sameResident は、伝えている間に ResetReported を呼ばれていないか（呼ばれていたら、前の常駐に伝わったのかもしれない）
func (w *Watcher) tell(id, tool string, send func(session, tool string) error, took func(st *sessionState, sameResident bool)) {
	w.mu.Lock()
	st, ok := w.sessions[id]
	resets := w.resets
	w.mu.Unlock()
	if !ok {
		return
	}
	var err error
	if send != nil {
		err = send(id, tool)
	}
	w.mu.Lock()
	if err == nil {
		took(st, w.resets == resets)
	}
	changed := st.tellFails != (err != nil)
	st.tellFails = err != nil
	w.mu.Unlock()
	if changed && w.cfg.OnTellError != nil {
		w.cfg.OnTellError(id, err)
	}
}

func nextBackoff(current, base, maxDelay time.Duration) time.Duration {
	if current <= 0 {
		return base
	}
	next := current * 2
	if next > maxDelay {
		return maxDelay
	}
	return next
}

// inspectSteps は、stepOffset 以降のステップから、次の stepOffset と今許可待ち中のツール鍵一覧を返す。
// 終端状態と「taskDetails 付きの RUNNING（すでにバックグラウンド実行中）」の先頭連続分だけ stepOffset を進め、未確定のステップは飛ばさない
func inspectSteps(offset int, steps []rawStep) (newOffset int, waiting []string, invalid bool) {
	newOffset = offset
	advancing := true
	for i, s := range steps {
		if s.Status == "" {
			return offset, nil, true
		}
		absIdx := offset + i
		if advancing && canAdvanceOffset(s) {
			newOffset = absIdx + 1
		} else {
			advancing = false
		}
		if s.Status == stepStatusWaiting && hasPermissionInteraction(s) {
			key := fmt.Sprintf("step:%d", absIdx)
			if s.Metadata != nil && s.Metadata.ToolCall != nil && s.Metadata.ToolCall.ID != "" {
				key = s.Metadata.ToolCall.ID
			}
			waiting = append(waiting, key)
		}
	}
	return newOffset, waiting, false
}

func canAdvanceOffset(s rawStep) bool {
	switch s.Status {
	case stepStatusDone, stepStatusError, stepStatusCanceled, stepStatusCancelled:
		return true
	case stepStatusRunning:
		return hasJSONObject(s.TaskDetails)
	default:
		return false
	}
}

func hasPermissionInteraction(s rawStep) bool {
	return s.RequestedInteraction != nil && hasJSONObject(s.RequestedInteraction.Permission)
}

func hasJSONObject(raw json.RawMessage) bool {
	trimmed := bytes.TrimSpace(raw)
	return len(trimmed) > 0 && !bytes.Equal(trimmed, []byte("null"))
}
