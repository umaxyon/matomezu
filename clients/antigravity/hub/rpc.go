// Package hub は、デスクトップ版の Antigravity のハブ（language_server）とローカル通信する部品。
//
// ハブがサイドカーに渡すローカルの口（ANTIGRAVITY_LS_ADDRESS・ANTIGRAVITY_CSRF_TOKEN）を使う:
//   - 公式組み込みスキル conversations 記載の口（x-antigravity-csrf-token）:
//     product.v1.ConversationService/GetConversation・ListConversations・CreateConversation
//   - 非公開の口（x-codeium-csrf-token）:
//     exa.language_server_pb.LanguageServerService/GetCascadeTrajectorySteps（許可待ちの定期監視と、会話のコンパクトが済んだかの確かめ）・
//     SendUserCascadeMessage（会話のコンパクトのコマンドを送る）
//
// 鍵（token）はログ・エラー文・URL に一切書き出さず、ローカル（loopback）のアドレス以外には送らない。
// matomezu の常駐やほかのパッケージは読まない
package hub

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"
)

const (
	// DefaultHTTPTimeout は、ハブへの 1 回の HTTP 呼び出しの既定のタイムアウト
	DefaultHTTPTimeout = 3 * time.Second
	// DefaultClearTimeout は、会話のクリア（新規会話作成）の RPC の既定のタイムアウト
	DefaultClearTimeout = 15 * time.Second

	// maxResponseBytes は、ハブからの 1 回の応答を読む上限（長い会話の初回 8MB 程度は通し、際限なく読まない）
	maxResponseBytes = 32 << 20

	listConversationsPath  = "product.v1.ConversationService/ListConversations"
	getConversationPath    = "product.v1.ConversationService/GetConversation"
	createConversationPath = "product.v1.ConversationService/CreateConversation"
	getStepsPath           = "exa.language_server_pb.LanguageServerService/GetCascadeTrajectorySteps"
	sendMessagePath        = "exa.language_server_pb.LanguageServerService/SendUserCascadeMessage"

	headerConversationCSRF = "x-antigravity-csrf-token"
	headerCodeiumCSRF      = "x-codeium-csrf-token"

	runStateIdle       = "RUN_STATE_IDLE"
	runStateRunning    = "RUN_STATE_RUNNING"
	runStateCancelling = "RUN_STATE_CANCELLING"
)

// HubError は、ハブとのローカル通信で起きた失敗の要約（鍵は含まない）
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

// Error は、error インタフェースを満たす（鍵は含まない）
func (e HubError) Error() string { return e.String() }

// same は、e と other が同じ読み口の同じ種類の失敗か
func (e HubError) same(other HubError) bool {
	return e.Endpoint == other.Endpoint && e.Kind == other.Kind
}

// Client は、デスクトップ版のハブへのローカル Connect-RPC クライアント
type Client struct {
	Address    string       // ANTIGRAVITY_LS_ADDRESS（host:port。loopback のみ許可）
	Token      string       // ANTIGRAVITY_CSRF_TOKEN（ログやエラー文に一切出さない）
	HubVersion string       // ANTIGRAVITY_LS_VERSION（診断用）
	HTTP       *http.Client // nil なら呼び出し側に応じた既定のクライアントを使う
}

// IsLoopbackAddress は、addr（host:port）がローカル（localhost・127.0.0.1・::1 など loopback）を指しているか
func IsLoopbackAddress(addr string) bool {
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

// Conversation は、GetConversation が返す会話の状態とメタデータ（必要な項目のみ）
type Conversation struct {
	RunState      string
	ProjectID     string
	EnvironmentID string
}

type conversationResp struct {
	Conversation *conversationFields `json:"conversation"`
	conversationFields
}

type conversationFields struct {
	ID       string `json:"id"`
	Metadata struct {
		ProjectID     string `json:"projectId"`
		EnvironmentID string `json:"environmentId"`
	} `json:"metadata"`
	State struct {
		RunState string `json:"runState"`
	} `json:"state"`
}

func (c Client) httpClient(timeout time.Duration) *http.Client {
	if c.HTTP != nil {
		return c.HTTP
	}
	return &http.Client{Timeout: timeout}
}

func (c Client) postRPC(ctx context.Context, timeout time.Duration, path, csrfHeader string, payload map[string]any) (int, []byte, error) {
	reqBody, err := json.Marshal(payload)
	if err != nil {
		return 0, nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://"+c.Address+"/"+path, bytes.NewReader(reqBody))
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Connect-Protocol-Version", "1")
	req.Header.Set(csrfHeader, c.Token)
	resp, err := c.httpClient(timeout).Do(req)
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

// GetConversation は、会話 convID の実行状態とメタデータを読む（404 で code が not_found のときだけ notFound=true）。
// 非 loopback には送らない
func (c Client) GetConversation(ctx context.Context, convID string) (conv Conversation, notFound bool, hubErr *HubError) {
	if !IsLoopbackAddress(c.Address) {
		return Conversation{}, false, &HubError{
			HubVersion: c.HubVersion,
			Endpoint:   getConversationPath,
			Kind:       "non-loopback",
			Detail:     "refused to send token to non-loopback address",
		}
	}
	status, body, err := c.postRPC(ctx, DefaultHTTPTimeout, getConversationPath, headerConversationCSRF, map[string]any{"conversationId": convID})
	if err != nil {
		return Conversation{}, false, &HubError{HubVersion: c.HubVersion, Endpoint: getConversationPath, Kind: "connect", Detail: sanitizeErr(err, c.Token)}
	}
	if status == http.StatusNotFound && isConversationNotFound(body) {
		return Conversation{}, true, nil
	}
	if status != http.StatusOK {
		return Conversation{}, false, &HubError{HubVersion: c.HubVersion, Endpoint: getConversationPath, Kind: fmt.Sprintf("status-%d", status)}
	}
	var resp conversationResp
	if err := json.Unmarshal(body, &resp); err != nil {
		return Conversation{}, false, &HubError{HubVersion: c.HubVersion, Endpoint: getConversationPath, Kind: "decode", Detail: "invalid JSON"}
	}
	f := resp.conversationFields
	if resp.Conversation != nil {
		if f.State.RunState == "" {
			f.State.RunState = resp.Conversation.State.RunState
		}
		if f.Metadata.ProjectID == "" {
			f.Metadata.ProjectID = resp.Conversation.Metadata.ProjectID
		}
		if f.Metadata.EnvironmentID == "" {
			f.Metadata.EnvironmentID = resp.Conversation.Metadata.EnvironmentID
		}
	}
	switch f.State.RunState {
	case runStateIdle, runStateRunning, runStateCancelling:
		return Conversation{
			RunState:      f.State.RunState,
			ProjectID:     f.Metadata.ProjectID,
			EnvironmentID: f.Metadata.EnvironmentID,
		}, false, nil
	default:
		return Conversation{}, false, &HubError{HubVersion: c.HubVersion, Endpoint: getConversationPath, Kind: "unexpected-state", Detail: fmt.Sprintf("runState=%q", f.State.RunState)}
	}
}

func isConversationNotFound(body []byte) bool {
	var e struct {
		Code string `json:"code"`
	}
	return json.Unmarshal(body, &e) == nil && e.Code == "not_found"
}

func sanitizeErr(err error, token string) string {
	s := err.Error()
	if token != "" {
		s = strings.ReplaceAll(s, token, "[redacted]")
	}
	return s
}

type stepsResp struct {
	Steps []rawStep `json:"steps"`
}

type rawStep struct {
	Type                 string          `json:"type"`
	UserInput            json.RawMessage `json:"userInput"`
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

// getSteps は、会話 convID の offset 番目からのステップを読む（会話が無ければ notFound）。非 loopback には送らない
func (c Client) getSteps(ctx context.Context, timeout time.Duration, convID string, offset int) (steps []rawStep, notFound bool, hubErr *HubError) {
	if !IsLoopbackAddress(c.Address) {
		return nil, false, c.hubError(getStepsPath, "non-loopback", "refused to send token to non-loopback address")
	}
	payload := map[string]any{"cascadeId": convID}
	if offset > 0 {
		payload["stepOffset"] = offset
	}
	status, body, err := c.postRPC(ctx, timeout, getStepsPath, headerCodeiumCSRF, payload)
	if err != nil {
		return nil, false, c.hubError(getStepsPath, "connect", sanitizeErr(err, c.Token))
	}
	if status == http.StatusNotFound {
		// 会話不在（code: not_found）とエンドポイント消失（404 HTML/プレーンテキストなど）を見分ける
		if isConversationNotFound(body) {
			return nil, true, nil
		}
		return nil, false, c.hubError(getStepsPath, "status-404", "endpoint or resource not found")
	}
	if status != http.StatusOK {
		return nil, false, c.hubError(getStepsPath, fmt.Sprintf("status-%d", status), "")
	}
	var resp stepsResp
	if err := json.Unmarshal(body, &resp); err != nil {
		return nil, false, c.hubError(getStepsPath, "decode", "invalid JSON")
	}
	return resp.Steps, false, nil
}
