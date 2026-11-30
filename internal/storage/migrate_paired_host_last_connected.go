package storage

import (
	"database/sql"
	"encoding/json"
)

// addPairedHostLastConnected は、ペアリングしたホストに lastConnectedAt（最後に確かめてつながっていた時刻）を足す: 持っていない物は pairedAt
// （ペアリングしたときはつながっていた）。もう値のある物は変えない。種類の表（rec_<n>）と、伝えられる前の records の行の両方を書き換える
func addPairedHostLastConnected(tx *sql.Tx) error {
	return rewriteBodies(tx, pairedHostKind, func(body map[string]json.RawMessage) bool {
		if _, ok := body["lastConnectedAt"]; ok {
			return false
		}
		at, ok := body["pairedAt"]
		if !ok {
			return false
		}
		body["lastConnectedAt"] = at
		return true
	})
}
