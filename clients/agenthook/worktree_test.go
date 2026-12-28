package agenthook

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// WorktreeEditNotice は、編集したファイル（相対・まだ無いフォルダの物も）の worktree ごとに 1 度だけ常駐に知らせ、git の外のファイルは知らせない
func TestWorktreeEditNoticeTellsEachWorktreeOnce(t *testing.T) {
	root := t.TempDir()
	repo := filepath.Join(root, "repo")
	if err := os.Mkdir(repo, 0o700); err != nil {
		t.Fatal(err)
	}
	git := GitPorts{Worktree: func(dir string) (aiwire.Worktree, bool) {
		return aiwire.Worktree{Local: "repo"}, dir == repo
	}}
	var bodies []map[string]any
	api := func(body []byte) ([]byte, error) {
		var b map[string]any
		_ = json.Unmarshal(body, &b)
		bodies = append(bodies, b)
		return []byte(`{"notice":"N"}`), nil
	}
	hook := Input{SessionID: "S", Cwd: repo}
	ports := Ports{API: func(string) API { return api }, Git: git}
	got := ports.WorktreeEditNotice(hook, []string{"a.go", filepath.Join(repo, "new", "dir", "b.go"), filepath.Join(root, "out.txt")})
	if got != "N" || len(bodies) != 1 {
		t.Fatalf("notice %q, bodies %v", got, bodies)
	}
	if edit := bodies[0]["edit"].(map[string]any); edit["local"] != "repo" || bodies[0]["at"].(map[string]any)["local"] != "repo" {
		t.Fatalf("body %v", bodies[0])
	}
	if _, ok := bodies[0]["subagent"]; ok {
		t.Fatalf("a subagent was told: %v", bodies[0])
	}
	hook.AgentID = "C"
	if ports.WorktreeEditNotice(hook, []string{"a.go"}); bodies[1]["subagent"] != "C" {
		t.Fatalf("the subagent was not told: %v", bodies[1])
	}
	bodies = bodies[:1]
	if got := ports.WorktreeEditNotice(Input{Cwd: repo}, []string{"a.go"}); got != "" || len(bodies) != 1 {
		t.Fatal("told without a session id")
	}
}
