package storage

import (
	"database/sql"
	"errors"
	"fmt"
)

// dropVisitorParticipants は、ビジター（ワークルームを持たない、読むだけの AI）の参加者を消す: 受け入れ済みのビジター（state が visitor）と、
// ビジターとして頼んだ要求中の参加者（as が visitor）。参加者のレコードは、種類の表（rec_<n>）か、種類を伝えられる前の表 records に在る
func dropVisitorParticipants(tx *sql.Tx) error {
	const isVisitor = `json_valid(body) AND (json_extract(body, '$.state') = 'visitor' OR json_extract(body, '$.as') = 'visitor')`
	if _, err := tx.Exec(`DELETE FROM records WHERE subject = ? AND `+isVisitor, participantKind); err != nil {
		return err
	}
	var n int64
	err := tx.QueryRow(`SELECT n FROM kinds WHERE subject = ?`, participantKind).Scan(&n)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	_, err = tx.Exec(fmt.Sprintf(`DELETE FROM rec_%d WHERE `, n) + isVisitor)
	return err
}
