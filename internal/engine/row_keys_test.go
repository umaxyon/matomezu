package engine

import (
	"encoding/json"
	"testing"
)

// 行の鍵は行と同じ順に並び、同じ本文なら同じ鍵、本文が変われば別の鍵になる
func TestRowKeysFollowBodies(t *testing.T) {
	t.Parallel()
	a := json.RawMessage(`{"id":"p1","title":"前"}`)
	b := json.RawMessage(`{"id":"p2","title":"前"}`)
	changed := json.RawMessage(`{"id":"p1","title":"後"}`)
	keys := rowKeys([]json.RawMessage{a, b})
	if len(keys) != 2 || keys[0] == keys[1] {
		t.Fatalf("keys = %v", keys)
	}
	if again := rowKeys([]json.RawMessage{b, a}); again[0] != keys[1] || again[1] != keys[0] {
		t.Fatalf("keys do not follow the rows: %v, %v", keys, again)
	}
	if next := rowKeys([]json.RawMessage{changed}); next[0] == keys[0] {
		t.Fatal("a changed body kept its key")
	}
}
