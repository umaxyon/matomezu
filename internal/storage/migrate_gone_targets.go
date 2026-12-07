package storage

import (
	"database/sql"
	"encoding/json"
)

// adminSuccessor は、管理者の印の後任待ち（指していたワークルームが消えた印。base の ADMIN_SUCCESSOR の写し）
const adminSuccessor = "successor"

// dropGoneTargets は、消えたレコードを指したまま残った値を、消えた先の片付けと同じ形に直す（それまでは読む側が「無い」と読み替えていた）:
// チケットの担当から無いワークルームを、チケットのストーリーから無いストーリーを外し、無いワークルームのカレントワーク（id がワークルームの id）を消し、
// 無いワークルームを指す管理者の印を後任待ちにする（by は外す）。レコードは種類の表（rec_<n>）か、種類を伝えられる前の表 records に在る。索引キーは、起動で種類を伝えたときに常駐が作り直す
func dropGoneTargets(tx *sql.Tx) error {
	workrooms, err := recordIDs(tx, workroomKind)
	if err != nil {
		return err
	}
	stories, err := recordIDs(tx, storyKind)
	if err != nil {
		return err
	}
	if err := rewriteBodies(tx, ticketKind, func(body map[string]json.RawMessage) bool {
		changed := false
		var assignees []string
		if json.Unmarshal(body["assignees"], &assignees) == nil && assignees != nil {
			kept := make([]string, 0, len(assignees))
			for _, id := range assignees {
				if workrooms[id] {
					kept = append(kept, id)
				}
			}
			if len(kept) != len(assignees) {
				raw, err := json.Marshal(kept)
				if err != nil {
					return false
				}
				body["assignees"], changed = raw, true
			}
		}
		var story string
		if json.Unmarshal(body["story"], &story) == nil && story != "" && !stories[story] {
			delete(body, "story")
			changed = true
		}
		return changed
	}); err != nil {
		return err
	}
	if err := deleteRecords(tx, currentWorkKind, func(id string) bool { return !workrooms[id] }); err != nil {
		return err
	}
	return rewriteBodies(tx, adminMarkKind, func(body map[string]json.RawMessage) bool {
		var w string
		if json.Unmarshal(body["workroom"], &w) != nil || w == "none" || w == adminSuccessor || workrooms[w] {
			return false
		}
		// 後任待ちは利用者が選んだ物でないので、選んだか（by）は外す
		body["workroom"] = json.RawMessage(`"` + adminSuccessor + `"`)
		delete(body, "by")
		return true
	})
}

// recordIDs は、種類 subject のレコードの id の集まり（種類の表と records の両方から）
func recordIDs(tx *sql.Tx, subject string) (map[string]bool, error) {
	ids := map[string]bool{}
	read := func(query string, args ...any) error {
		rows, err := tx.Query(query, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				return err
			}
			ids[id] = true
		}
		return rows.Err()
	}
	if err := read(`SELECT id FROM records WHERE subject = ?`, subject); err != nil {
		return nil, err
	}
	table, err := kindTable(tx, subject)
	if err != nil || table == "" {
		return ids, err
	}
	return ids, read(`SELECT id FROM ` + table)
}

// deleteRecords は、種類 subject のレコードのうち、gone が true を返す id の物を消す（種類の表と records の両方から）
func deleteRecords(tx *sql.Tx, subject string, gone func(id string) bool) error {
	ids, err := recordIDs(tx, subject)
	if err != nil {
		return err
	}
	table, err := kindTable(tx, subject)
	if err != nil {
		return err
	}
	for id := range ids {
		if !gone(id) {
			continue
		}
		if _, err := tx.Exec(`DELETE FROM records WHERE subject = ? AND id = ?`, subject, id); err != nil {
			return err
		}
		if table != "" {
			if _, err := tx.Exec(`DELETE FROM `+table+` WHERE id = ?`, id); err != nil {
				return err
			}
		}
	}
	return nil
}
