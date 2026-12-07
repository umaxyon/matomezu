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

// addStoryPrompt は、ストーリーにプロンプト（prompt）を空で戻す（dropStoryPrompt で外した物）。
// 種類の表と、伝えられる前の records の行の両方を書き換える
func addStoryPrompt(tx *sql.Tx) error {
	return rewriteBodies(tx, storyKind, func(body map[string]json.RawMessage) bool {
		if _, ok := body["prompt"]; ok {
			return false
		}
		body["prompt"] = json.RawMessage(`""`)
		return true
	})
}
