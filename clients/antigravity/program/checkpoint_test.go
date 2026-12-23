package program

import (
	"os"
	"path/filepath"
	"testing"
)

func TestCheckpointDetectionAndRemember(t *testing.T) {
	dir := t.TempDir()
	tp := filepath.Join(dir, "transcript_full.jsonl")
	write := func(s string) {
		t.Helper()
		if err := os.WriteFile(tp, []byte(s), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	write("{\"step_index\":0,\"type\":\"USER_INPUT\"}\n{\"step_index\":1,\"type\":\"PLANNER_RESPONSE\"}\n")
	if _, ok := NewCheckpoint(dir, tp); ok {
		t.Fatal("expected no checkpoint yet")
	}

	write("{\"step_index\":0,\"type\":\"USER_INPUT\"}\n{\"step_index\":1,\"type\":\"PLANNER_RESPONSE\"}\n{\"step_index\":3,\"type\":\"CHECKPOINT\"}\n")
	idx, ok := NewCheckpoint(dir, tp)
	if !ok || idx != 3 {
		t.Fatalf("got (%d, %v), want (3, true)", idx, ok)
	}

	RememberCheckpoint(dir, idx)
	if _, ok := NewCheckpoint(dir, tp); ok {
		t.Fatal("same checkpoint should not trigger twice")
	}

	write("{\"step_index\":3,\"type\":\"CHECKPOINT\"}\n{\"step_index\":10,\"type\":\"CHECKPOINT\"}\n")
	idx, ok = NewCheckpoint(dir, tp)
	if !ok || idx != 10 {
		t.Fatalf("second checkpoint got (%d, %v), want (10, true)", idx, ok)
	}
}

func TestReadDesktopModel(t *testing.T) {
	base := t.TempDir()
	dir := filepath.Join(base, "brain", "conv-1")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	RememberModel(dir, "gemini-4-neon-high")
	getenv := func(k string) string {
		if k == "ANTIGRAVITY_APP_DATA_DIR" {
			return base
		}
		return ""
	}
	if got := ReadDesktopModel(getenv, "", "conv-1"); got != "gemini-4-neon-high" {
		t.Fatalf("ReadDesktopModel = %q, want gemini-4-neon-high", got)
	}
	if got := ReadDesktopModel(getenv, "", "../escape"); got != "" {
		t.Fatalf("path traversal should return empty, got %q", got)
	}
}
