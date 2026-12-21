package program

// Antigravity のファイルの編集のツールの入力から編集したファイルを読む所と、編集の直後に常駐が答えた文（worktree 重複通知）を、
// 次のモデルの呼び出しまで会話の成果物のフォルダに書き留める所（PostToolUse の答えは会話に文を足せない。足せるのは PreInvocation）

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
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

// heldNoticeFile は、会話の成果物のフォルダの中の、まだ会話に足していない worktree 重複通知を書き留めるファイル
const heldNoticeFile = ".matomezu-worktree-notice"

// HoldNotice は、文 text を、会話の成果物のフォルダ dir に書き留めた物の後ろに足す（dir か text が空なら何もしない）
func HoldNotice(dir, text string) {
	if dir == "" || strings.TrimSpace(text) == "" {
		return
	}
	path := filepath.Join(dir, heldNoticeFile)
	if b, err := os.ReadFile(path); err == nil && len(b) > 0 {
		text = string(b) + "\n" + text
	}
	_ = os.WriteFile(path, []byte(text), 0o600)
}

// TakeNotice は、会話の成果物のフォルダ dir に書き留めた文を読んで消す（無ければ空）
func TakeNotice(dir string) string {
	if dir == "" {
		return ""
	}
	path := filepath.Join(dir, heldNoticeFile)
	b, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	_ = os.Remove(path)
	return string(b)
}
