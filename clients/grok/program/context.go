package program

// AI のコンテキストの大きさ: 端末版の Grok が会話ごとに書く記録から、今のコンテキストの量と上限を読む（フックの入力には量が来ない）。
// 記録の形は Grok が公式に約束した物ではないので、頼る所はこのファイルに閉じる

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// Home は、Grok の設定と記録のフォルダ（GROK_HOME か、利用者のホームの .grok。分からなければ空）
func Home() string {
	if dir := os.Getenv("GROK_HOME"); dir != "" {
		return dir
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(home, ".grok")
}

// ReadContextUse は、Grok のフォルダ home の下の、会話 session の記録から、今のコンテキストの量と上限を読む（読めなければ NoContextUse）。
// 量は updates.jsonl から読む。signals.json にも量（contextTokensUsed）はあるが、ターンの終わりにだけ書かれ、会話のコンパクトのあとも古いまま残る
func ReadContextUse(home, session string) aiwire.ContextUse {
	if home == "" || session == "" || strings.ContainsAny(session, `/\*?[`) || strings.Contains(session, "..") {
		return agenthook.NoContextUse
	}
	updates, _ := filepath.Glob(filepath.Join(home, "sessions", "*", session, "updates.jsonl"))
	if len(updates) != 1 {
		return agenthook.NoContextUse
	}
	return agenthook.WithScale(usedTokens(updates[0]), contextWindow(filepath.Join(filepath.Dir(updates[0]), "signals.json")))
}

// updateLine は、updates.jsonl の 1 行のうち読む所。
// turn_completed の行にある usage.totalTokens はターンの合計なので、読まない
type updateLine struct {
	Params struct {
		Update struct {
			Kind string `json:"sessionUpdate"`
		} `json:"update"`
		Meta struct {
			TotalTokens int64 `json:"totalTokens"`
		} `json:"_meta"`
	} `json:"params"`
}

// usedTokens は、記録 updates の最後の量（読めなければ 0）。
// ツールの呼び出しの行の量はモデルの答えた値で、文の途中の行（agent_message_chunk など）の量は、その前の値に足した見積もり。
// 会話の最初とコンパクトの直後の見積もりには元にする値が無く、実際よりずっと小さいので、前にツールの呼び出しかターンの終わりがあるときだけ使う
func usedTokens(updates string) int64 {
	var used, estimate int64
	agentio.ScanBackward(updates, func(line []byte) bool {
		if !bytes.Contains(line, []byte(`"sessionUpdate"`)) {
			return false
		}
		var l updateLine
		if json.Unmarshal(line, &l) != nil {
			return false
		}
		switch l.Params.Update.Kind {
		case "compaction_checkpoint", "auto_compact_completed":
			return true
		case "tool_call", "tool_call_update":
			if used = estimate; used == 0 {
				used = l.Params.Meta.TotalTokens
			}
		case "turn_completed":
			used = estimate
		default:
			if estimate == 0 {
				estimate = l.Params.Meta.TotalTokens
			}
		}
		return used > 0
	})
	return used
}

// contextWindow は、signals から読むモデルの上限（まだ無いか読めなければ 0）
func contextWindow(signals string) int64 {
	data, err := os.ReadFile(signals)
	if err != nil {
		return 0
	}
	var s struct {
		Window int64 `json:"contextWindowTokens"`
	}
	if json.Unmarshal(data, &s) != nil {
		return 0
	}
	return s.Window
}
