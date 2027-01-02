package hub

import (
	"context"
	"encoding/json"
	"net/http"
	"time"
)

// OpenedWaits は、常駐につながってから会話を調べ直すまでの間。開き直す前の通り道が残っている間は、常駐は送り先を移さない
var OpenedWaits = []time.Duration{0, time.Second, 3 * time.Second, 8 * time.Second}

// Opened は、このハブが知らせを渡せる通常の会話の id を返す。画面に出ていない会話もハブが受け持つ。
// ListConversations の既定どおり、アーカイブした会話と子の会話を除く。参加しているかは常駐が見分ける
func (c Client) Opened() []string {
	if !IsLoopbackAddress(c.Address) || c.Token == "" {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), DefaultHTTPTimeout)
	defer cancel()
	var ids []string
	seen := map[string]bool{}
	req := map[string]any{"pageSize": 100, "includeArchived": false}
	for {
		status, body, err := c.postRPC(ctx, DefaultHTTPTimeout, listConversationsPath, headerConversationCSRF, req)
		var page struct {
			Conversations []struct {
				ID          string `json:"id"`
				Annotations struct {
					Archived bool `json:"archived"`
				} `json:"annotations"`
				Metadata struct {
					Parent string `json:"parentConversationId"`
				} `json:"metadata"`
			} `json:"conversations"`
			Next string `json:"nextPageToken"`
		}
		if err != nil || status != http.StatusOK || json.Unmarshal(body, &page) != nil {
			return ids
		}
		for _, conv := range page.Conversations {
			if conv.ID != "" && !conv.Annotations.Archived && conv.Metadata.Parent == "" {
				ids = append(ids, conv.ID)
			}
		}
		if page.Next == "" || seen[page.Next] {
			return ids
		}
		seen[page.Next] = true
		req["pageToken"] = page.Next
	}
}
