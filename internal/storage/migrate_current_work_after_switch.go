package storage

import (
	"database/sql"
	"encoding/json"
)

// addCurrentWorkAfterSwitch は、チケットを指すカレントワークに、今の作業になったあと始めるか待つか（afterSwitch）を足す:
// 持っていない物は "start"（待機指定の無い作業は始める）。チケットを指さない物（ticket が none）と、もう値のある物は変えない。
// 種類の表（rec_<n>）と、伝えられる前の records の行の両方を書き換える
func addCurrentWorkAfterSwitch(tx *sql.Tx) error {
	return rewriteBodies(tx, currentWorkKind, func(body map[string]json.RawMessage) bool {
		if _, ok := body["afterSwitch"]; ok {
			return false
		}
		var ticket string
		if json.Unmarshal(body["ticket"], &ticket) != nil || ticket == "" || ticket == "none" {
			return false
		}
		body["afterSwitch"] = json.RawMessage(`"start"`)
		return true
	})
}
