package main

import (
	"encoding/json"
	"os/exec"
	"path/filepath"
	"testing"
)

// worktreeEditNotice は、編集したファイル（相対・まだ無いフォルダの物も）の worktree ごとに 1 度だけ常駐に知らせ、git の外のファイルは知らせない
func TestWorktreeEditNoticeTellsEachWorktreeOnce(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	root := t.TempDir()
	repo := filepath.Join(root, "repo")
	if out, err := exec.Command("git", "init", "-q", repo).CombinedOutput(); err != nil {
		t.Fatalf("git init: %v %s", err, out)
	}
	var bodies []map[string]any
	api := func(body []byte) ([]byte, error) {
		var b map[string]any
		_ = json.Unmarshal(body, &b)
		bodies = append(bodies, b)
		return []byte(`{"notice":"N"}`), nil
	}
	hook := hookInput{SessionID: "S", Cwd: repo}
	got := worktreeEditNotice(hook, []string{"a.go", filepath.Join(repo, "new", "dir", "b.go"), filepath.Join(root, "out.txt")}, liveGit(), api)
	if got != "N" || len(bodies) != 1 {
		t.Fatalf("notice %q, bodies %v", got, bodies)
	}
	want, _ := gitWorktree(repo)
	if edit := bodies[0]["edit"].(map[string]any); edit["local"] != want.Local || bodies[0]["at"].(map[string]any)["local"] != want.Local {
		t.Fatalf("body %v, want %v", bodies[0], want)
	}
	if _, ok := bodies[0]["subagent"]; ok {
		t.Fatalf("a subagent was told: %v", bodies[0])
	}
	hook.AgentID = "C"
	if worktreeEditNotice(hook, []string{"a.go"}, liveGit(), api); bodies[1]["subagent"] != "C" {
		t.Fatalf("the subagent was not told: %v", bodies[1])
	}
	bodies = bodies[:1]
	if got := worktreeEditNotice(hookInput{Cwd: repo}, []string{"a.go"}, liveGit(), api); got != "" || len(bodies) != 1 {
		t.Fatal("told without a session id")
	}
}
