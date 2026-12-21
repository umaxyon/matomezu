package program

import (
	"encoding/json"
	"testing"
)

// 編集のツール（write_file・edit_file）の入力の Path だけを、編集したファイルと読む
func TestEditPaths(t *testing.T) {
	in := sample(t, "PostToolUse-edit_file")
	if got := EditPaths(in.ToolCall.Name, in.ToolCall.Args); len(got) != 1 || got[0] != "/home/user/work/a.txt" {
		t.Errorf("edit_file %v", got)
	}
	if got := EditPaths("write_file", json.RawMessage(`{"Content":"x","Path":"b.txt"}`)); len(got) != 1 || got[0] != "b.txt" {
		t.Errorf("write_file %v", got)
	}
	for _, c := range []struct {
		name string
		args string
	}{{"read_file", `{"Path":"/a"}`}, {"run_command", `{"CommandLine":"ls"}`}, {"edit_file", `{"Path":""}`}, {"edit_file", `[]`}} {
		if got := EditPaths(c.name, json.RawMessage(c.args)); got != nil {
			t.Errorf("%s %s: %v", c.name, c.args, got)
		}
	}
}

// 書き留めた文は、足した順につなげて 1 度だけ読め、読んだら消える
func TestHoldAndTakeWorktreeNotice(t *testing.T) {
	dir := t.TempDir()
	HoldWorktreeNotice(dir, "A")
	HoldWorktreeNotice(dir, " ")
	HoldWorktreeNotice(dir, "B")
	HoldWorktreeNotice("", "C")
	if got := TakeWorktreeNotice(dir); got != "A\nB" {
		t.Fatalf("took %q", got)
	}
	if got := TakeWorktreeNotice(dir); got != "" {
		t.Fatalf("took again %q", got)
	}
	if got := TakeWorktreeNotice(""); got != "" {
		t.Fatalf("took from no folder %q", got)
	}
}
