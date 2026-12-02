package storage

import (
	"database/sql"
	"encoding/json"
)

// dropStoryPrompt は、ストーリーからプロンプト（prompt）を外す。
// 種類の表と、伝えられる前の records の行の両方を書き換える
func dropStoryPrompt(tx *sql.Tx) error {
	return rewriteBodies(tx, storyKind, func(body map[string]json.RawMessage) bool {
		if _, ok := body["prompt"]; !ok {
			return false
		}
		delete(body, "prompt")
		return true
	})
}
