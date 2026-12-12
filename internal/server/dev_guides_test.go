//go:build !embed

package server

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// 差し替えのファイルの guide は全文の、index は目次のページのタイプに置かれ、空の文字は消し、ファイルの無いタイプとほかの表はそのまま
func TestWithDevGuides(t *testing.T) {
	path := filepath.Join(t.TempDir(), "guides.json")
	if err := os.WriteFile(path, []byte(`{"d":{"guide":"G","index":"I"},"m":{"guide":""}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv(devGuidesEnv, path)
	entries := withDevGuides(json.RawMessage(`{"version":"v","pageTypes":[{"id":"d"},{"id":"m","drawingGuide":"old"},{"id":"x"}]}`))
	var got struct {
		Version   string           `json:"version"`
		PageTypes []map[string]any `json:"pageTypes"`
	}
	if err := json.Unmarshal(entries, &got); err != nil {
		t.Fatal(err)
	}
	if got.Version != "v" || got.PageTypes[0]["drawingGuide"] != "G" || got.PageTypes[1]["drawingGuide"] != nil || got.PageTypes[2]["drawingGuide"] != nil {
		t.Fatalf("entries: %s", entries)
	}
	index := withDevGuides(json.RawMessage(`{"version":"v","index":{"pageTypes":[{"id":"d"}],"actions":[]}}`))
	var gotIndex struct {
		Index struct {
			PageTypes []map[string]any `json:"pageTypes"`
			Actions   []any            `json:"actions"`
		} `json:"index"`
	}
	if err := json.Unmarshal(index, &gotIndex); err != nil {
		t.Fatal(err)
	}
	if gotIndex.Index.PageTypes[0]["drawingGuide"] != "I" || gotIndex.Index.Actions == nil {
		t.Fatalf("index: %s", index)
	}
	t.Setenv(devGuidesEnv, "")
	if string(withDevGuides(json.RawMessage(`{"a":1}`))) != `{"a":1}` {
		t.Fatal("without the env it changes nothing")
	}
}
