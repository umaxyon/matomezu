package program

// Codex のファイルの編集（apply_patch）の入力から、編集したファイルを読む所（worktree 重複通知の編集先）

import (
	"encoding/json"
	"strings"
)

// ApplyPatchName は、Codex のファイルの編集のツールの名前（フックの tool_name）
const ApplyPatchName = "apply_patch"

// PatchPaths は、apply_patch のツールの入力 input（{"command": パッチの文}）が足す・直す・消す・移すファイルのパス（パッチに書かれたまま。読めなければ無い）
func PatchPaths(input json.RawMessage) []string {
	var in struct {
		Command string `json:"command"`
	}
	if json.Unmarshal(input, &in) != nil {
		return nil
	}
	var paths []string
	for _, line := range strings.Split(in.Command, "\n") {
		line = strings.TrimRight(line, "\r")
		for _, head := range []string{"*** Add File: ", "*** Update File: ", "*** Delete File: ", "*** Move to: "} {
			if p, ok := strings.CutPrefix(line, head); ok && strings.TrimSpace(p) != "" {
				paths = append(paths, strings.TrimSpace(p))
			}
		}
	}
	return paths
}
