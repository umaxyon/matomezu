package storage

import (
	"database/sql"
	"encoding/json"
)

// addPairedHostReceiverPayloads は、ペアリングしたホストに receiverPayloads（そのホストから届いたレシーバー宛ての 1 通を受けるか）を足す: 持っていない物は not-accepted
// （core/def/subject.ts の PAIRED_HOST_RECEIVER_PAYLOADS の既定）。もう値のある物は変えない。種類の表（rec_<n>）と、伝えられる前の records の行の両方を書き換える
func addPairedHostReceiverPayloads(tx *sql.Tx) error {
	return rewriteBodies(tx, pairedHostKind, func(body map[string]json.RawMessage) bool {
		if _, ok := body["receiverPayloads"]; ok {
			return false
		}
		body["receiverPayloads"] = json.RawMessage(`"not-accepted"`)
		return true
	})
}
