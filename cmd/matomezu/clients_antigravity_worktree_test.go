package main

import (
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// ファイルを編集したツールのあと、編集先の worktree を常駐に知らせ、答えの文を次のモデルの呼び出しで 1 度だけ会話に足す
// （ターンの頭なら、常駐がターンの始まりに渡す文の後ろに。サブエージェントの会話でも足す）
func TestAntigravityWorktreeEditNotice(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	repo := filepath.Join(t.TempDir(), "repo")
	if out, err := exec.Command("git", "init", "-q", repo).CombinedOutput(); err != nil {
		t.Fatalf("git init: %v %s", err, out)
	}
	h, calls := fakeAgyHooks(map[string]string{
		"api/ai/worktree-edit": `{"notice":"another AI works here"}`,
		"api/ai/talked":        `{"forAI":"turn started"}`,
	})
	edit := agySample(t, "PostToolUse-edit_file")
	edit.Cwd = repo
	edit.ToolCall.Args = []byte(`{"Path":"` + filepath.ToSlash(filepath.Join(repo, "a.txt")) + `","Target":"a","Replacement":"b"}`)
	if got := agyInjected(t, h.contextUse(edit)); got != "" {
		t.Fatalf("PostToolUse injected %q", got)
	}
	var told []agyCall
	for _, c := range *calls {
		if c.path == "api/ai/worktree-edit" {
			told = append(told, c)
		}
	}
	want, _ := gitWorktree(repo)
	if len(told) != 1 || told[0].body["sessionId"] != edit.RootConversationID || told[0].body["edit"].(map[string]any)["local"] != want.Local {
		t.Fatalf("told %v", told)
	}

	later := agySample(t, "PreInvocation-later")
	later.ArtifactDirectoryPath = edit.ArtifactDirectoryPath
	if got := agyInjected(t, h.prompt(later)); got != "another AI works here" {
		t.Fatalf("later invocation injected %q", got)
	}
	if got := agyInjected(t, h.prompt(later)); got != "" {
		t.Fatalf("injected again %q", got)
	}

	h.contextUse(edit)
	start := agySample(t, "PreInvocation")
	start.ArtifactDirectoryPath = edit.ArtifactDirectoryPath
	if got := agyInjected(t, h.prompt(start)); !strings.HasPrefix(got, "turn started") || !strings.HasSuffix(got, "another AI works here") {
		t.Fatalf("turn start injected %q", got)
	}

	h.contextUse(edit)
	child := later
	child.ConversationID = "child"
	if got := agyInjected(t, h.prompt(child)); got != "another AI works here" {
		t.Fatalf("subagent invocation injected %q", got)
	}
}

// 編集のツールでなければ、worktree を知らせない
func TestAntigravityNoWorktreeForOtherTools(t *testing.T) {
	h, calls := fakeAgyHooks(nil)
	h.contextUse(agySample(t, "PostToolUse"))
	for _, c := range *calls {
		if c.path == "api/ai/worktree-edit" {
			t.Fatalf("told %v", c)
		}
	}
}
