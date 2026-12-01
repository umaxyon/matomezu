package storage

import (
	"database/sql"
	"encoding/json"
	"strings"
)

// addStoryPrefix は、プロジェクトにストーリープレフィクス（storyPrefix。英字 1 字）を足す: 持っていないプロジェクトは S。
// ストーリープレフィクスはどのプロジェクトのチケットプレフィクスとも重ならない（大文字小文字を分けない）ので、
// チケットプレフィクスが S のプロジェクトがあれば、どのチケットプレフィクスとも重ならない英字を A から順に選ぶ。
// もう値のある物は変えない。種類の表（rec_<n>）と、伝えられる前の records の行の両方を書き換える
func addStoryPrefix(tx *sql.Tx) error {
	taken := map[string]bool{}
	if err := rewriteBodies(tx, projectKind, func(body map[string]json.RawMessage) bool {
		var prefix string
		if json.Unmarshal(body["prefix"], &prefix) == nil {
			taken[strings.ToLower(strings.TrimSpace(prefix))] = true
		}
		return false
	}); err != nil {
		return err
	}
	letter := "S"
	if taken["s"] {
		for c := 'A'; c <= 'Z'; c++ {
			if !taken[strings.ToLower(string(c))] {
				letter = string(c)
				break
			}
		}
	}
	raw, err := json.Marshal(letter)
	if err != nil {
		return err
	}
	return rewriteBodies(tx, projectKind, func(body map[string]json.RawMessage) bool {
		if _, ok := body["storyPrefix"]; ok {
			return false
		}
		body["storyPrefix"] = raw
		return true
	})
}
