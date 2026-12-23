// Package permission は、デスクトップ版の Antigravity のハブ（language_server）から、matomezu に参加中の会話がツールの許可を待っているかを定期に見張り、
// 許可待ちの始まりと終わりを知らせる（非公開の口を扱う名前付きの部品）。
//
// Antigravity デスクトップ版は許可の画面が出てもフックを呼ばないため、ハブがサイドカーに渡すローカルの口（ANTIGRAVITY_LS_ADDRESS・ANTIGRAVITY_CSRF_TOKEN）を使う:
//  1. product.v1.ConversationService/GetConversation（x-antigravity-csrf-token）で state.runState を読み、RUN_STATE_IDLE の会話はステップを読まない
//  2. RUN_STATE_IDLE 以外の会話だけ exa.language_server_pb.LanguageServerService/GetCascadeTrajectorySteps（x-codeium-csrf-token、stepOffset 付き）を読み、
//     status == "CORTEX_STEP_STATUS_WAITING" かつ requestedInteraction.permission が存在するステップを許可待ちと見る
//
// 非公開の口が Antigravity の更新などで壊れたときは、エラーを返さず印を出さないだけにする（すでに立っていた印は下ろし、連続失敗時はバックオフする）。
// 鍵（token）は、ログ・エラー文・URL に一切書き出さず、ローカル（loopback）のアドレス以外には送らない。
// matomezu の常駐やほかのパッケージは読まない
package permission

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
)

const (
	// DefaultInterval は、参加中の会話を見に行く既定の間隔
	DefaultInterval = 2 * time.Second
	// DefaultMaxBackoff は、連続失敗時に延ばす間隔の上限
	DefaultMaxBackoff = 30 * time.Second
	// DefaultHTTPTimeout は、ハブへの 1 回の HTTP 呼び出しのタイムアウト
	DefaultHTTPTimeout = 3 * time.Second

	// maxResponseBytes は、ハブからの 1 回の応答を読む上限（長い会話の初回 8MB 程度は通し、際限なく読まない）
	maxResponseBytes = 32 << 20

	getConversationPath = "product.v1.ConversationService/GetConversation"
	getStepsPath        = "exa.language_server_pb.LanguageServerService/GetCascadeTrajectorySteps"

	headerConversationCSRF = "x-antigravity-csrf-token"
	headerCodeiumCSRF      = "x-codeium-csrf-token"

	runStateIdle       = "RUN_STATE_IDLE"
	runStateRunning    = "RUN_STATE_RUNNING"
	runStateCancelling = "RUN_STATE_CANCELLING"

	stepStatusWaiting    = "CORTEX_STEP_STATUS_WAITING"
	stepStatusRunning    = "CORTEX_STEP_STATUS_RUNNING"
	stepStatusDone       = "CORTEX_STEP_STATUS_DONE"
	stepStatusError      = "CORTEX_STEP_STATUS_ERROR"
	stepStatusCanceled   = "CORTEX_STEP_STATUS_CANCELED"
	stepStatusCancelled  = "CORTEX_STEP_STATUS_CANCELLED"
)

// HubError は、非公開の口やハブ全体で起きた読み取り失敗の要約（鍵は含まない）
type HubError struct {
	HubVersion string // ANTIGRAVITY_LS_VERSION（分からなければ空）
	Endpoint   string // 失敗した RPC のパス
	Kind       string // 失敗の種類（non-loopback・connect・status-401・decode・unexpected-state など）
	Detail     string // 短い理由（鍵は含めない）
}

// String は、診断用の 1 行（鍵は含まない）
func (e HubError) String() string {
	ver := e.HubVersion
	if ver == "" {
		ver = "unknown"
	}
	if e.Detail == "" {
		return fmt.Sprintf("hub=%s endpoint=%s kind=%s", ver, e.Endpoint, e.Kind)
	}
	return fmt.Sprintf("hub=%s endpoint=%s kind=%s detail=%s", ver, e.Endpoint, e.Kind, e.Detail)
}

// Config は、Watcher の設定
type Config struct {
	Address    string        // ANTIGRAVITY_LS_ADDRESS（host:port。loopback のみ許可）
	Token      string        // ANTIGRAVITY_CSRF_TOKEN（ログやエラー文に一切出さない）
	HubVersion string        // ANTIGRAVITY_LS_VERSION（診断用）
	Interval   time.Duration // ポーリング間隔（0 なら DefaultInterval）
	MaxBackoff time.Duration // 連続失敗時の最大間隔（0 なら DefaultMaxBackoff）
	Client     *http.Client  // nil なら DefaultHTTPTimeout のクライアントを使う
	Now        func() time.Time

	// OnAsked は、会話 session でツール鍵 tool の許可待ちを新しく見つけたときに呼ばれる
	OnAsked func(session, tool string)
	// OnAnswered は、会話 session で許可待ちが解けたときに呼ばれる（tool が空なら全部を解く）
	OnAnswered func(session, tool string)
	// OnHubError は、ハブ全体の失敗が始まった・原因が変わったときに 1 度だけ呼ばれる（1 会話の 404 では呼ばない）
	OnHubError func(HubError)
	// OnHubRecovered は、ハブ全体の失敗から回復したときに 1 度だけ呼ばれる
	OnHubRecovered func()
}

// Watcher は、参加中の会話の許可待ちを定期に見張る
type Watcher struct {
	cfg    Config
	client *http.Client
	now    func() time.Time

	mu       sync.Mutex
	sessions map[string]*sessionState // 監視対象の会話 id → 状態
	hubErr   *HubError                // 直近のハブ全体の失敗（正常なら nil）
	hubDelay time.Duration            // 次のハブ全体の再試行までの待ち
	hubNext  time.Time                // ハブ全体のバックオフ期限
	wake     chan struct{}            // 対象更新・再送要求の合図
}

type sessionState struct {
	offset    int             // 次に GetCascadeTrajectorySteps に渡す stepOffset
	asking    map[string]bool // 常駐に許可待ちと伝えたツール鍵
	failDelay time.Duration   // 1 会話だけの失敗（404 等）のバックオフ
	nextTry   time.Time       // その会話の次の試行時刻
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
		cfg:      cfg,
		client:   client,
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
			w.sessions[id] = &sessionState{asking: map[string]bool{}}
			changed = true
		}
	}
	w.mu.Unlock()
	if changed {
		w.signal()
	}
}

// ResetReported は、常駐に送信済みの許可待ち状態をリセットする（stepOffset は保つ）。
// 常駐が再起動して watch がつなぎ直したときに呼び、今も許可待ちの印を送り直す
func (w *Watcher) ResetReported() {
	w.mu.Lock()
	for _, st := range w.sessions {
		st.asking = map[string]bool{}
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

	if !isLoopbackAddress(w.cfg.Address) {
		w.handleHubError(HubError{
			HubVersion: w.cfg.HubVersion,
			Endpoint:   getConversationPath,
			Kind:       "non-loopback",
			Detail:     "refused to send token to non-loopback address",
		})
		return
	}

	anySuccess := false
	for _, id := range ids {
		if ctx.Err() != nil {
			return
		}
		w.mu.Lock()
		st, ok := w.sessions[id]
		if !ok {
			w.mu.Unlock()
			continue
		}
		if !st.nextTry.IsZero() && now.Before(st.nextTry) {
			w.mu.Unlock()
			continue
		}
		offset := st.offset
		w.mu.Unlock()

		runState, notFound, hubErr := w.getConversation(ctx, id)
		if hubErr != nil {
			w.handleHubError(*hubErr)
			return
		}
		if notFound {
			w.handleSessionNotFound(id, now)
			continue
		}
		anySuccess = true
		w.clearSessionBackoff(id)

		if runState == runStateIdle {
			w.syncAsking(id, nil)
			continue
		}

		steps, notFound, hubErr := w.getSteps(ctx, id, offset)
		if hubErr != nil {
			w.handleHubError(*hubErr)
			return
		}
		if notFound {
			w.handleSessionNotFound(id, now)
			continue
		}

		newOffset, waitingKeys, invalid := inspectSteps(offset, steps)
		if invalid {
			w.handleHubError(HubError{
				HubVersion: w.cfg.HubVersion,
				Endpoint:   getStepsPath,
				Kind:       "unexpected-step",
				Detail:     "step missing status field",
			})
			return
		}
		w.updateOffset(id, newOffset)
		w.syncAsking(id, waitingKeys)
	}

	if anySuccess {
		w.handleHubRecovered()
	}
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
	}
}

func (w *Watcher) handleSessionNotFound(id string, now time.Time) {
	clearAll := false
	w.mu.Lock()
	if st, ok := w.sessions[id]; ok {
		if len(st.asking) > 0 {
			st.asking = map[string]bool{}
			clearAll = true
		}
		st.failDelay = nextBackoff(st.failDelay, w.cfg.Interval, w.cfg.MaxBackoff)
		st.nextTry = now.Add(st.failDelay)
	}
	w.mu.Unlock()
	if clearAll && w.cfg.OnAnswered != nil {
		w.cfg.OnAnswered(id, "")
	}
}

func (w *Watcher) handleHubError(err HubError) {
	now := w.now()
	var toClear []string
	var notify *HubError
	w.mu.Lock()
	for id, st := range w.sessions {
		if len(st.asking) > 0 {
			st.asking = map[string]bool{}
			toClear = append(toClear, id)
		}
	}
	slices.Sort(toClear)
	w.hubDelay = nextBackoff(w.hubDelay, w.cfg.Interval, w.cfg.MaxBackoff)
	w.hubNext = now.Add(w.hubDelay)
	if w.hubErr == nil || w.hubErr.Endpoint != err.Endpoint || w.hubErr.Kind != err.Kind {
		cp := err
		w.hubErr = &cp
		notify = &cp
	}
	w.mu.Unlock()

	if w.cfg.OnAnswered != nil {
		for _, id := range toClear {
			w.cfg.OnAnswered(id, "")
		}
	}
	if notify != nil && w.cfg.OnHubError != nil {
		w.cfg.OnHubError(*notify)
	}
}

func (w *Watcher) handleHubRecovered() {
	recovered := false
	w.mu.Lock()
	if w.hubErr != nil {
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

// syncAsking は、会話 id で今見えている許可待ち鍵 waitingKeys と前回伝えた集合の差分だけ OnAsked / OnAnswered を呼ぶ
func (w *Watcher) syncAsking(id string, waitingKeys []string) {
	current := make(map[string]bool, len(waitingKeys))
	for _, k := range waitingKeys {
		current[k] = true
	}
	var added, removed []string
	w.mu.Lock()
	st, ok := w.sessions[id]
	if !ok {
		w.mu.Unlock()
		return
	}
	for k := range current {
		if !st.asking[k] {
			st.asking[k] = true
			added = append(added, k)
		}
	}
	for k := range st.asking {
		if !current[k] {
			delete(st.asking, k)
			removed = append(removed, k)
		}
	}
	w.mu.Unlock()

	slices.Sort(added)
	slices.Sort(removed)
	if w.cfg.OnAsked != nil {
		for _, k := range added {
			w.cfg.OnAsked(id, k)
		}
	}
	if w.cfg.OnAnswered != nil {
		for _, k := range removed {
			w.cfg.OnAnswered(id, k)
		}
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

// isLoopbackAddress は、addr（host:port）がローカル（localhost・127.0.0.1・::1 など loopback）を指しているか
func isLoopbackAddress(addr string) bool {
	host, port, err := net.SplitHostPort(addr)
	if err != nil || host == "" || port == "" {
		return false
	}
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

type conversationResp struct {
	Conversation *struct {
		State struct {
			RunState string `json:"runState"`
		} `json:"state"`
	} `json:"conversation"`
	State struct {
		RunState string `json:"runState"`
	} `json:"state"`
}

func (w *Watcher) getConversation(ctx context.Context, convID string) (runState string, notFound bool, hubErr *HubError) {
	status, body, err := w.postRPC(ctx, getConversationPath, headerConversationCSRF, map[string]any{"conversationId": convID})
	if err != nil {
		return "", false, &HubError{HubVersion: w.cfg.HubVersion, Endpoint: getConversationPath, Kind: "connect", Detail: sanitizeErr(err, w.cfg.Token)}
	}
	if status == http.StatusNotFound {
		return "", true, nil
	}
	if status != http.StatusOK {
		return "", false, &HubError{HubVersion: w.cfg.HubVersion, Endpoint: getConversationPath, Kind: fmt.Sprintf("status-%d", status)}
	}
	var resp conversationResp
	if err := json.Unmarshal(body, &resp); err != nil {
		return "", false, &HubError{HubVersion: w.cfg.HubVersion, Endpoint: getConversationPath, Kind: "decode", Detail: "invalid JSON"}
	}
	rs := resp.State.RunState
	if rs == "" && resp.Conversation != nil {
		rs = resp.Conversation.State.RunState
	}
	switch rs {
	case runStateIdle, runStateRunning, runStateCancelling:
		return rs, false, nil
	default:
		return "", false, &HubError{HubVersion: w.cfg.HubVersion, Endpoint: getConversationPath, Kind: "unexpected-state", Detail: fmt.Sprintf("runState=%q", rs)}
	}
}

type stepsResp struct {
	Steps []rawStep `json:"steps"`
}

type rawStep struct {
	Status               string          `json:"status"`
	TaskDetails          json.RawMessage `json:"taskDetails"`
	RequestedInteraction *struct {
		Permission json.RawMessage `json:"permission"`
	} `json:"requestedInteraction"`
	Metadata *struct {
		ToolCall *struct {
			ID string `json:"id"`
		} `json:"toolCall"`
	} `json:"metadata"`
}

func (w *Watcher) getSteps(ctx context.Context, convID string, offset int) ([]rawStep, bool, *HubError) {
	payload := map[string]any{"cascadeId": convID}
	if offset > 0 {
		payload["stepOffset"] = offset
	}
	status, body, err := w.postRPC(ctx, getStepsPath, headerCodeiumCSRF, payload)
	if err != nil {
		return nil, false, &HubError{HubVersion: w.cfg.HubVersion, Endpoint: getStepsPath, Kind: "connect", Detail: sanitizeErr(err, w.cfg.Token)}
	}
	if status == http.StatusNotFound {
		// 会話不在（code: not_found）とエンドポイント消失（404 HTML/プレーンテキストなど）を見分ける
		if isConversationNotFound(body) {
			return nil, true, nil
		}
		return nil, false, &HubError{HubVersion: w.cfg.HubVersion, Endpoint: getStepsPath, Kind: "status-404", Detail: "endpoint or resource not found"}
	}
	if status != http.StatusOK {
		return nil, false, &HubError{HubVersion: w.cfg.HubVersion, Endpoint: getStepsPath, Kind: fmt.Sprintf("status-%d", status)}
	}
	var resp stepsResp
	if err := json.Unmarshal(body, &resp); err != nil {
		return nil, false, &HubError{HubVersion: w.cfg.HubVersion, Endpoint: getStepsPath, Kind: "decode", Detail: "invalid JSON"}
	}
	return resp.Steps, false, nil
}

func isConversationNotFound(body []byte) bool {
	var e struct {
		Code string `json:"code"`
	}
	return json.Unmarshal(body, &e) == nil && e.Code == "not_found"
}

func (w *Watcher) postRPC(ctx context.Context, path, csrfHeader string, payload map[string]any) (int, []byte, error) {
	reqBody, err := json.Marshal(payload)
	if err != nil {
		return 0, nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://"+w.cfg.Address+"/"+path, bytes.NewReader(reqBody))
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Connect-Protocol-Version", "1")
	req.Header.Set(csrfHeader, w.cfg.Token)
	resp, err := w.client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
	if err != nil {
		return 0, nil, err
	}
	if len(body) > maxResponseBytes {
		return 0, nil, errors.New("response exceeded size limit")
	}
	return resp.StatusCode, body, nil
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

func sanitizeErr(err error, token string) string {
	s := err.Error()
	if token != "" {
		s = strings.ReplaceAll(s, token, "[redacted]")
	}
	return s
}
