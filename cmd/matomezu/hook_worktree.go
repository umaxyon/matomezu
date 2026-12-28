package main

// worktree 重複通知の、AI の側の部品から呼ぶ所: 編集のフックが、編集したファイルの worktree の値と、AI のプログラムが動くディレクトリの値を常駐に知らせ、
// 常駐が答えた文（ほかの AI の居る worktree を編集したときの知らせ）を AI に渡す

import (
	"encoding/json"
	"os"
	"path/filepath"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// worktreeEditNotice は、フック hook が編集した（する）ファイル paths（絶対か、hook.Cwd からの相対）の worktree ごとに常駐 api へ知らせ、
// AI に渡す文を答える（無ければ空）。常駐が立っていない・セッション id が無い・git が読めないなら何もしない
func worktreeEditNotice(hook hookInput, paths []string, git gitPorts, api hookAPI) string {
	if api == nil || hook.SessionID == "" {
		return ""
	}
	seen := map[string]bool{}
	var notice string
	at, atOK := git.worktree(hook.Cwd)
	for _, p := range paths {
		if !filepath.IsAbs(p) {
			if hook.Cwd == "" {
				continue
			}
			p = filepath.Join(hook.Cwd, p)
		}
		edit, ok := git.worktree(existingDir(filepath.Dir(p)))
		if !ok || seen[edit.Local] {
			continue
		}
		seen[edit.Local] = true
		body := aiwire.WorktreeEdit{SessionID: hook.SessionID, Host: hook.Host, HostSpace: hostSpace(hook.Host), Edit: edit}
		if hook.AgentID != "" {
			body.Subagent = hook.AgentID
		}
		if atOK {
			body.At = &at
		}
		b, _ := json.Marshal(body)
		out, err := api(b)
		if err != nil {
			continue
		}
		var got aiwire.WorktreeNotice
		if json.Unmarshal(out, &got) == nil && got.Notice != "" {
			if notice != "" {
				notice += "\n"
			}
			notice += got.Notice
		}
	}
	return notice
}

// existingDir は、フォルダ dir か、その上で最初にあるフォルダ（新しいフォルダにファイルを足すときは、まだ無い。無ければ空）
func existingDir(dir string) string {
	for {
		if st, err := os.Stat(dir); err == nil && st.IsDir() {
			return dir
		}
		up := filepath.Dir(dir)
		if up == dir {
			return ""
		}
		dir = up
	}
}

// hookContextOutput は、フックのイベント event の答えで、AI に文 text を渡す JSON（Claude Code と Codex の hookSpecificOutput.additionalContext）
func hookContextOutput(event, text string) []byte {
	b, _ := json.Marshal(map[string]any{"hookSpecificOutput": map[string]string{"hookEventName": event, "additionalContext": text}})
	return b
}
