package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestNewPluginTakesTheFolderNameAsIDAndPrintsNextSteps(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "hello")
	var out bytes.Buffer
	if err := newPlugin(dir, "", &out); err != nil {
		t.Fatal(err)
	}
	text, err := os.ReadFile(filepath.Join(dir, "matomezu.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(text), `"id": "hello"`) {
		t.Fatalf("matomezu.json: %s", text)
	}
	if !strings.Contains(out.String(), "bun install") || !strings.Contains(out.String(), "bun test\n  matomezu install-plugin .\n") || !strings.Contains(out.String(), "matomezu pack-plugin .") {
		t.Fatalf("printed: %s", out.String())
	}
}
