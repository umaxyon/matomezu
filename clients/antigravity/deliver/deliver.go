// Package deliver は、デスクトップ版の Antigravity の会話に matomezu の起こす知らせを渡す（ハブのサイドカーの中の matomezu antigravity deliver の中身）。
// ハブの実行ファイルの agentapi で、get-conversation-metadata で会話が在るかを確かめ、send-message で本文をシステムメッセージとして送る。
// 止まっている会話はターンを始め、ターンの途中なら同じターンに入る。agentapi は無い会話にも送れたと答える（届かずに溜まる）ので、先に確かめる。
// matomezu の常駐やほかのパッケージは読まない（共に使う形の clients/agentio は除く）
package deliver

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os/exec"
	"strings"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// Deliver は、ハブの実行ファイル exe の agentapi で、会話 session に本文 text を送る（無い会話なら Absent、読めない・断られたら Failed）
func Deliver(ctx context.Context, exe, session, text string) (agentio.Result, error) {
	if session == "" {
		return agentio.Absent, errors.New("no session id of the conversation")
	}
	out, err := exec.CommandContext(ctx, exe, metadataArgs(session)...).Output()
	if err != nil {
		if conversationMissing(out) {
			return agentio.Absent, nil
		}
		return agentio.Failed, fmt.Errorf("agentapi get-conversation-metadata: %w: %s", err, bytes.TrimSpace(out))
	}
	if out, err := exec.CommandContext(ctx, exe, sendArgs(session, text)...).Output(); err != nil {
		return agentio.Failed, fmt.Errorf("agentapi send-message: %w: %s", err, bytes.TrimSpace(out))
	}
	return agentio.Delivered, nil
}

// metadataArgs は、会話 session の様子を読む agentapi の引数（実行ファイルに続く物）
func metadataArgs(session string) []string {
	return []string{"agentapi", "get-conversation-metadata", session}
}

// sendArgs は、会話 session に本文 text をシステムメッセージとして送る agentapi の引数（実行ファイルに続く物。本文が - で始まっても引数と読まれないよう -- のあとに置く）
func sendArgs(session, text string) []string {
	return []string{"agentapi", "send-message", "--", session, text}
}

// conversationMissing は、metadataArgs の答え out が、その会話が無いと言っているか
func conversationMissing(out []byte) bool {
	var r struct {
		Error string `json:"error"`
	}
	return json.Unmarshal(out, &r) == nil && strings.Contains(r.Error, "code = NotFound")
}
