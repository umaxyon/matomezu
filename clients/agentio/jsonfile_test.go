package agentio

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestReadJSONObjectRefusesNull(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "settings.json")
	if err := os.WriteFile(path, []byte("null"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := ReadJSONObject(path); err == nil {
		t.Fatal("null was read as an object")
	}
}

func TestReadJSONObjectMissingIsEmpty(t *testing.T) {
	got, err := ReadJSONObject(filepath.Join(t.TempDir(), "missing.json"))
	if err != nil || len(got) != 0 {
		t.Fatalf("missing = %v, %v", got, err)
	}
}

func TestWriteJSONObjectReplaces(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.json")
	if err := WriteJSONObject(path, map[string]any{"a": 1}, "settings-*.json"); err != nil {
		t.Fatal(err)
	}
	if err := WriteJSONObject(path, map[string]any{"a": 2}, "settings-*.json"); err != nil {
		t.Fatal(err)
	}
	got, err := ReadJSONObject(path)
	if err != nil {
		t.Fatal(err)
	}
	n, ok := got["a"].(json.Number)
	if !ok || n.String() != "2" {
		t.Fatalf("a = %#v", got["a"])
	}
}
