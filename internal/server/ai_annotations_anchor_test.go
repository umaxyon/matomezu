package server

import (
	"encoding/json"
	"testing"
)

// スパン（オブジェクト）を結び付く物に持つアノテーションも読み分けられ、物の id にはスパンを数えない
func TestPickReadsSpanAnchors(t *testing.T) {
	t.Parallel()
	list := []json.RawMessage{
		json.RawMessage(`{"page":"p1","awaits":true,"anchors":[{"field":"text","start":2,"end":4}],"workroom":""}`),
		json.RawMessage(`{"page":"p1","awaits":true,"anchors":["x1",{"field":"text","start":0,"end":1}],"workroom":""}`),
	}
	if got := pick(list, awaitingFor("w")); len(got) != 2 {
		t.Fatalf("awaiting: got %d, want 2", len(got))
	}
	onX1 := pick(list, func(a aiAnnotation) bool {
		ids := anchorIDs(a)
		return len(ids) == 1 && ids[0] == "x1"
	})
	if len(onX1) != 1 {
		t.Fatalf("on x1: got %d, want 1", len(onX1))
	}
}
