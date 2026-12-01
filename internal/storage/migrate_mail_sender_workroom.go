package storage

import (
	"database/sql"
	"encoding/json"
)

// addMailSenderWorkroom は、郵便の送り手（sender）に、送り手の参加者が入っているワークルームの id（workroom）を足す。
// 参加者が今ワークルームに入っていなければ（参加者が無い・ビジター・外れた）、送り手を外す（鳥を出さないだけで、郵便は残る）。
// もう値のある物は変えない。種類の表（rec_<n>）と、伝えられる前の records の行の両方を書き換える
func addMailSenderWorkroom(tx *sql.Tx) error {
	rooms := map[string]json.RawMessage{}
	if err := readBodies(tx, participantKind, func(id string, body []byte) {
		var p struct {
			State    string          `json:"state"`
			Workroom json.RawMessage `json:"workroom"`
		}
		if json.Unmarshal(body, &p) == nil && p.State == "joined" && len(p.Workroom) > 0 {
			rooms[id] = p.Workroom
		}
	}); err != nil {
		return err
	}
	return rewriteBodies(tx, mailKind, func(body map[string]json.RawMessage) bool {
		raw, ok := body["sender"]
		if !ok {
			return false
		}
		var sender map[string]json.RawMessage
		if json.Unmarshal(raw, &sender) != nil || sender == nil {
			return false
		}
		if _, has := sender["workroom"]; has {
			return false
		}
		var participant string
		_ = json.Unmarshal(sender["participant"], &participant)
		room, found := rooms[participant]
		if !found {
			delete(body, "sender")
			return true
		}
		sender["workroom"] = room
		next, err := json.Marshal(sender)
		if err != nil {
			return false
		}
		body["sender"] = next
		return true
	})
}
