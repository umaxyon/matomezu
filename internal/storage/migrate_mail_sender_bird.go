package storage

import (
	"database/sql"
	"encoding/json"
)

// dropMailSenderBird は、郵便の送り手（sender）から、送ったときの鳥と配色（bird・palette）を外す（画面は送り手のワークルームの今の物を引く）。
// 種類の表（rec_<n>）と、伝えられる前の records の行の両方を書き換える
func dropMailSenderBird(tx *sql.Tx) error {
	return rewriteBodies(tx, mailKind, func(body map[string]json.RawMessage) bool {
		var sender map[string]json.RawMessage
		if json.Unmarshal(body["sender"], &sender) != nil || sender == nil {
			return false
		}
		_, bird := sender["bird"]
		_, palette := sender["palette"]
		if !bird && !palette {
			return false
		}
		delete(sender, "bird")
		delete(sender, "palette")
		next, err := json.Marshal(sender)
		if err != nil {
			return false
		}
		body["sender"] = next
		return true
	})
}
