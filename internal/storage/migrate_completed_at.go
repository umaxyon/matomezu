package storage

import (
	"database/sql"
	"encoding/json"
)

// addCompletedAt は、プロジェクトの完了のレーンにあるチケットに、閉じた時点（completedAt）を足す。
// 時点はチケット履歴のいちばん新しい完了の行の時点で、完了の行の無い物（完了のレーンを付け替えて完了になった物）は最終更新（updatedAt）。
// もう持つ物と、完了のレーンに無い物（完了の行があっても、完了のレーンから出した物）は変えない
func addCompletedAt(tx *sql.Tx) error {
	doneLanes := map[string]string{}
	if err := readBodies(tx, projectKind, func(id string, body []byte) {
		var p struct {
			DoneLane string `json:"doneLane"`
		}
		if json.Unmarshal(body, &p) == nil && p.DoneLane != "" {
			doneLanes[id] = p.DoneLane
		}
	}); err != nil {
		return err
	}
	completedAt := map[string]string{}
	if err := readBodies(tx, historyKind, func(_ string, body []byte) {
		var h struct {
			Ticket string `json:"ticket"`
			Topic  string `json:"topic"`
			At     string `json:"at"`
		}
		if json.Unmarshal(body, &h) == nil && h.Topic == "@matomezu/taskboard:topic-complete" && h.At > completedAt[h.Ticket] {
			completedAt[h.Ticket] = h.At
		}
	}); err != nil {
		return err
	}
	return rewriteBodies(tx, ticketKind, func(body map[string]json.RawMessage) bool {
		if _, ok := body["completedAt"]; ok {
			return false
		}
		var id, project, lane, updatedAt string
		if json.Unmarshal(body["id"], &id) != nil || json.Unmarshal(body["project"], &project) != nil ||
			json.Unmarshal(body["lane"], &lane) != nil {
			return false
		}
		if doneLanes[project] == "" || doneLanes[project] != lane {
			return false
		}
		at := completedAt[id]
		if at == "" {
			if json.Unmarshal(body["updatedAt"], &updatedAt) != nil || updatedAt == "" {
				return false
			}
			at = updatedAt
		}
		b, err := json.Marshal(at)
		if err != nil {
			return false
		}
		body["completedAt"] = b
		return true
	})
}
