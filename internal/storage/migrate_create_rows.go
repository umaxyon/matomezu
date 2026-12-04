package storage

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"time"
)

const topicCreate = "@matomezu/taskboard:topic-create"

// addCreateRows は、起票の行を持たないチケットに、チケット履歴の起票の行を足す（それまで画面はチケットの createdAt・createdBy から起票を見せていた）。
// 行の id は create-<チケットの id>、時点と書いた者はチケットの createdAt・createdBy。起票したときのレーンと担当は分からないので書かない。
// 種類の表（rec_<n>）があればそこへ、無ければ伝えられる前の records の行に入れる（索引キーは起動のときに入る）
func addCreateRows(tx *sql.Tx) error {
	has := map[string]bool{}
	if err := readBodies(tx, historyKind, func(_ string, body []byte) {
		var h struct {
			Ticket string `json:"ticket"`
			Topic  string `json:"topic"`
		}
		if json.Unmarshal(body, &h) == nil && h.Topic == topicCreate {
			has[h.Ticket] = true
		}
	}); err != nil {
		return err
	}
	type row struct {
		ID     string          `json:"id"`
		Ticket string          `json:"ticket"`
		Topic  string          `json:"topic"`
		Text   string          `json:"text"`
		At     string          `json:"at"`
		By     json.RawMessage `json:"by"`
	}
	var rows []row
	if err := readBodies(tx, ticketKind, func(id string, body []byte) {
		var t struct {
			CreatedAt string          `json:"createdAt"`
			CreatedBy json.RawMessage `json:"createdBy"`
		}
		if has[id] || json.Unmarshal(body, &t) != nil || t.CreatedAt == "" || len(t.CreatedBy) == 0 {
			return
		}
		rows = append(rows, row{"create-" + id, id, topicCreate, "", t.CreatedAt, t.CreatedBy})
	}); err != nil {
		return err
	}
	insert := `INSERT OR IGNORE INTO records (subject, id, body, version, updated_at) VALUES (?, ?, ?, 1, ?)`
	var n int
	switch err := tx.QueryRow(`SELECT n FROM kinds WHERE subject = ?`, historyKind).Scan(&n); err {
	case nil:
		insert = fmt.Sprintf(`INSERT OR IGNORE INTO rec_%d (id, body, version, updated_at) VALUES (?, ?, 1, ?)`, n)
	case sql.ErrNoRows:
	default:
		return err
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	for _, r := range rows {
		body, err := json.Marshal(r)
		if err != nil {
			return err
		}
		args := []any{r.ID, string(body), now}
		if n == 0 {
			args = append([]any{historyKind}, args...)
		}
		if _, err := tx.Exec(insert, args...); err != nil {
			return err
		}
	}
	return nil
}
