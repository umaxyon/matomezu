package program

// Antigravity のファイルの編集のツールの入力から編集したファイルを読む所と、編集の直後に常駐が答えた文（worktree 重複通知）を、
// 次のモデルの呼び出しまで会話の成果物のフォルダに書き留める所（PostToolUse の答えは会話に文を足せない。足せるのは PreInvocation）

import (
	"encoding/json"
	"fmt"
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

// worktreeNoticeFile は、会話の成果物のフォルダの中の、まだ会話に足していない worktree 重複通知を書き留めるファイル
const worktreeNoticeFile = ".matomezu-worktree-notice"

// HoldWorktreeNotice は、文 text を、会話の成果物のフォルダ dir に書き留めた物の後ろに足す（dir か text が空なら何もしない）。
// 編集のツールが並んで動くとフックも重なるので、1 回の書き込みで足す（常駐は組ごとに 1 度しか知らせず、消えた文は届かない）
func HoldWorktreeNotice(dir, text string) {
	if dir == "" || strings.TrimSpace(text) == "" {
		return
	}
	f, err := os.OpenFile(filepath.Join(dir, worktreeNoticeFile), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	_, _ = f.WriteString(text + "\n")
	_ = f.Close()
}

// TakeWorktreeNotice は、会話の成果物のフォルダ dir に書き留めた文を読んで消す（無ければ空）。
// 読む間に足された文を消さないよう、先にファイルを別の名前に移してから読む
func TakeWorktreeNotice(dir string) string {
	if dir == "" {
		return ""
	}
	taken := filepath.Join(dir, worktreeNoticeFile+fmt.Sprintf(".%d", os.Getpid()))
	if os.Rename(filepath.Join(dir, worktreeNoticeFile), taken) != nil {
		return ""
	}
	b, _ := os.ReadFile(taken)
	_ = os.Remove(taken)
	return strings.TrimSpace(string(b))
}
