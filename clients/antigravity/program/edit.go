package program

// Antigravity のファイルの編集のツールの入力から編集したファイルを読む所と、編集の直後に常駐が答えた文（worktree 重複通知）を、
// 次のモデルの呼び出しまで会話の成果物のフォルダに書き留める所（PostToolUse の答えは会話に文を足せない。足せるのは PreInvocation）

import (
	"encoding/json"
	"strings"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// editTools は、ファイルを編集する Antigravity のツールの名前（フックの toolCall.name）
var editTools = map[string]bool{"write_file": true, "edit_file": true}

// EditPaths は、ツール name の入力 args が編集するファイルのパス（入力の Path。編集のツールでない・読めなければ無い）
func EditPaths(name string, args json.RawMessage) []string {
	if !editTools[name] {
		return nil
	}
	var in struct {
		Path string `json:"Path"`
	}
	if json.Unmarshal(args, &in) != nil || strings.TrimSpace(in.Path) == "" {
		return nil
	}
	return []string{in.Path}
}

// worktreeNoticeFile は、会話の成果物のフォルダの中の、まだ会話に足していない worktree 重複通知を書き留めるファイル
const worktreeNoticeFile = ".matomezu-worktree-notice"

// HoldWorktreeNotice は、文 text を、会話の成果物のフォルダ dir に書き留める（agentio.HoldText）
func HoldWorktreeNotice(dir, text string) { agentio.HoldText(dir, worktreeNoticeFile, text) }

// TakeWorktreeNotice は、会話の成果物のフォルダ dir に書き留めた文を読んで消す（agentio.TakeText）
func TakeWorktreeNotice(dir string) string { return agentio.TakeText(dir, worktreeNoticeFile) }
