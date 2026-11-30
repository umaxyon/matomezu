package storage

import (
	"database/sql"
	"encoding/json"
)

// renamePairedHostNames は、ペアリングしたホストの nameAtPairing・userNameAtPairing（ペアリングしたときの名前）を name・userName（最後に聞いた名前）にする。
// 値はそのまま移す。もう name・userName を持つ物は変えない。種類の表（rec_<n>）と、伝えられる前の records の行の両方を書き換える
func renamePairedHostNames(tx *sql.Tx) error {
	return rewriteBodies(tx, pairedHostKind, func(body map[string]json.RawMessage) bool {
		changed := false
		for from, to := range map[string]string{"nameAtPairing": "name", "userNameAtPairing": "userName"} {
			v, ok := body[from]
			if !ok {
				continue
			}
			delete(body, from)
			if _, has := body[to]; !has {
				body[to] = v
			}
			changed = true
		}
		return changed
	})
}
