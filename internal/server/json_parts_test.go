package server

import (
	"encoding/json"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/storage"
)

// 要素ごとに書いた答えは、まとめて書いた答えと同じ文字になる
func TestJSONInPartsIsTheSameText(t *testing.T) {
	t.Parallel()
	type inner struct {
		A string         `json:"a,omitempty"`
		M map[string]int `json:"m"`
	}
	v := map[string]any{
		"pages":    []storage.Page{{ID: "p<1>", Body: json.RawMessage(`{ "title": "<b>&\u2028" , "n": [1, 2] }`), Version: 3}, {ID: "p2", Body: json.RawMessage(`null`)}},
		"records":  map[string]map[string]json.RawMessage{"b:k": {"z": json.RawMessage(`{"x": 1}`), "a": nil}, "a:k": {}, "none": nil},
		"counters": map[string]map[string]int64{"k": {"s": 4}},
		"any":      []any{nil, "x&y", 1.5, true, []string{}, []string(nil), map[string]any(nil), inner{}, &inner{A: "é"}, []byte("raw")},
		"raw":      json.RawMessage(`{"k" : [ ]}`),
		"when":     time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC),
		"byNumber": map[int]string{2: "b", 1: "a"},
		"nil":      nil,
	}
	whole, parts := httptest.NewRecorder(), httptest.NewRecorder()
	writeJSON(whole, v)
	writeJSONInParts(parts, v)
	if !json.Valid(whole.Body.Bytes()) || parts.Body.String() != whole.Body.String() {
		t.Fatalf("in parts:\n%s\nwhole:\n%s", parts.Body, whole.Body)
	}
	if got, want := parts.Header().Get("Content-Type"), whole.Header().Get("Content-Type"); got != want {
		t.Fatalf("content type = %q, want %q", got, want)
	}
}
