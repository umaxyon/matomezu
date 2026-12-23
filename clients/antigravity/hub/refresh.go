package hub

// 会話のクリア（M-0842）:
// 公式組み込みスキル conversations 記載の口（product.v1.ConversationService）を使い、
// 元の会話から projectId・environmentId を引き継いで新しい会話を作り、prompt を直接渡して 1 ターン目を始める。
// 失敗しても元の会話は消さず変更もしない

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
)

// RefreshRequest は、新しい会話を作るための指定
type RefreshRequest struct {
	OldConversationID string // 引き継ぎ元の会話 ID（GetConversation で projectId・environmentId を読む）
	Prompt            string // 新しい会話の 1 ターン目に送る文（必須）
	Model             string // 引き継ぐモデル名（空なら省略してハブの既定モデルに任せる）
	Title             string // 新しい会話のタイトル（空なら省略して自動生成に任せる）
}

// Refresh は、元の会話の設定を引き継いで新しい会話を作成し、Prompt で 1 ターン目を開始して新しい会話 ID を返す。
// 失敗時は鍵を含まない *HubError を返し、元の会話は一切変更しない
func (c Client) Refresh(ctx context.Context, req RefreshRequest) (string, *HubError) {
	if !IsLoopbackAddress(c.Address) {
		return "", &HubError{
			HubVersion: c.HubVersion,
			Endpoint:   createConversationPath,
			Kind:       "non-loopback",
			Detail:     "refused to send token to non-loopback address",
		}
	}
	if strings.TrimSpace(req.Prompt) == "" {
		return "", &HubError{
			HubVersion: c.HubVersion,
			Endpoint:   createConversationPath,
			Kind:       "empty-prompt",
			Detail:     "refresh prompt is empty",
		}
	}
	var projectID, environmentID string
	if req.OldConversationID != "" {
		conv, notFound, hubErr := c.GetConversation(ctx, req.OldConversationID)
		if hubErr != nil {
			return "", hubErr
		}
		if notFound {
			return "", &HubError{
				HubVersion: c.HubVersion,
				Endpoint:   getConversationPath,
				Kind:       "not-found",
				Detail:     "old conversation not found",
			}
		}
		projectID, environmentID = conv.ProjectID, conv.EnvironmentID
	}

	payload := map[string]any{
		"prompt": []map[string]string{{"text": req.Prompt}},
	}
	if projectID != "" {
		payload["projectId"] = projectID
		if environmentID != "" {
			payload["environmentId"] = environmentID
		}
	}
	if req.Model != "" {
		payload["model"] = req.Model
	}
	if req.Title != "" {
		payload["title"] = req.Title
	}

	status, body, err := c.postRPC(ctx, DefaultRefreshTimeout, createConversationPath, headerConversationCSRF, payload)
	if err != nil {
		return "", &HubError{
			HubVersion: c.HubVersion,
			Endpoint:   createConversationPath,
			Kind:       "connect",
			Detail:     sanitizeErr(err, c.Token),
		}
	}
	if status != http.StatusOK {
		return "", &HubError{
			HubVersion: c.HubVersion,
			Endpoint:   createConversationPath,
			Kind:       fmt.Sprintf("status-%d", status),
		}
	}
	var resp conversationResp
	if err := json.Unmarshal(body, &resp); err != nil {
		return "", &HubError{
			HubVersion: c.HubVersion,
			Endpoint:   createConversationPath,
			Kind:       "decode",
			Detail:     "invalid JSON",
		}
	}
	id := resp.ID
	if id == "" && resp.Conversation != nil {
		id = resp.Conversation.ID
	}
	if id == "" {
		return "", &HubError{
			HubVersion: c.HubVersion,
			Endpoint:   createConversationPath,
			Kind:       "missing-id",
			Detail:     "response missing conversation id",
		}
	}
	return id, nil
}
