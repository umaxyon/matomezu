package storage

import (
	"database/sql"
	"encoding/json"
)

const historyKind = "@matomezu/taskboard:ticket-history"

// addReleaseNotePending は、ticket-complete で完了したチケット（プロジェクトの完了のレーンにあり、チケット履歴に完了の行を持つ物）を、
// リリースノートの未記入（releaseNote が {"state":"pending"}）にする。もう releaseNote を持つ物と、完了の行の無い物（完了のレーンを付け替えて完了になった物）は変えない
func addReleaseNotePending(tx *sql.Tx) error {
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
	completed := map[string]bool{}
	if err := readBodies(tx, historyKind, func(_ string, body []byte) {
		var h struct {
			Ticket string `json:"ticket"`
			Topic  string `json:"topic"`
		}
		if json.Unmarshal(body, &h) == nil && h.Topic == "@matomezu/taskboard:topic-complete" {
			completed[h.Ticket] = true
		}
	}); err != nil {
		return err
	}
	return rewriteBodies(tx, ticketKind, func(body map[string]json.RawMessage) bool {
		if _, ok := body["releaseNote"]; ok {
			return false
		}
		var id, project, lane string
		if json.Unmarshal(body["id"], &id) != nil || json.Unmarshal(body["project"], &project) != nil ||
			json.Unmarshal(body["lane"], &lane) != nil {
			return false
		}
		if !completed[id] || doneLanes[project] == "" || doneLanes[project] != lane {
			return false
		}
		body["releaseNote"] = json.RawMessage(`{"state":"pending"}`)
		return true
	})
}
