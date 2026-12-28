package program

// AI のコンテキストの大きさ: Codex の会話の記録（rollout の jsonl。フックの入力の transcript_path）から、今のコンテキストの量と、上限（config.toml の自動圧縮の設定、記録の model_context_window、共通の目安の順）を読む。
// 会話の記録の形は Codex が公式に約束した物ではないので、頼る所はこのファイルの名前の付いた関数に閉じ、根拠を書く。

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"

	"github.com/pelletier/go-toml/v2"
	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// ReadContextUse は、会話の記録 rollout を後ろから読み、最後の量の知らせ（tokenCount）から、今のコンテキストの量と上限を読む。
// その知らせより後に圧縮の印（compacted）があれば読めない。書きかけの最後の行（改行で終わっていない物）は読まない
func ReadContextUse(rollout, home string) aiwire.ContextUse {
	use := agenthook.NoContextUse
	agentio.ScanBackward(rollout, func(line []byte) bool {
		var verdict lineVerdict
		use, verdict = judgeLine(line)
		return verdict != lineSkip
	})
	if use.Used == 0 {
		return agenthook.NoContextUse
	}
	if limit := autoCompactLimit(home); limit > 0 && (use.AIScale <= 0 || limit <= use.AIScale) {
		use.AIScale = limit
	}
	return agenthook.WithScale(use.Used, use.AIScale)
}

// autoCompactLimit は Codex の config.toml に明示した総量の基準。圧縮後の増加分だけを数える設定は棒の総量と比べられない。
func autoCompactLimit(home string) int64 {
	if home == "" {
		return 0
	}
	data, err := os.ReadFile(filepath.Join(home, "config.toml"))
	if err != nil {
		return 0
	}
	type limits struct {
		Limit int64  `toml:"model_auto_compact_token_limit"`
		Scope string `toml:"model_auto_compact_token_limit_scope"`
	}
	var config struct {
		limits
		Profile  string            `toml:"profile"`
		Profiles map[string]limits `toml:"profiles"`
	}
	if toml.Unmarshal(data, &config) != nil {
		return 0
	}
	if p, ok := config.Profiles[config.Profile]; ok {
		if p.Limit != 0 {
			config.Limit = p.Limit
		}
		if p.Scope != "" {
			config.Scope = p.Scope
		}
	}
	if config.Scope != "" && config.Scope != "total" {
		return 0
	}
	return config.Limit
}

// rolloutLine は、会話の記録の 1 行のうち読む所
type rolloutLine struct {
	Type    string `json:"type"`
	Payload struct {
		Type string `json:"type"`
		Info *struct {
			LastTokenUsage struct {
				TotalTokens int64 `json:"total_tokens"`
			} `json:"last_token_usage"`
			ModelContextWindow int64 `json:"model_context_window"`
		} `json:"info"`
	} `json:"payload"`
}

// lineVerdict は、会話の記録の 1 行を後ろから読んだときの扱い
type lineVerdict int

const (
	lineSkip lineVerdict = iota // 読み飛ばす
	lineStop                    // ここで止める（量が読めたか、圧縮の印か、量の読めない知らせ）
)

// judgeLine は、会話の記録の 1 行 line を後ろから読んだときの扱い。文字の照らしは JSON を読むかの篩だけにし（ツールの結果の中にも同じ文字が出る）、
// 決めるのは上の段の type と payload.type
func judgeLine(line []byte) (aiwire.ContextUse, lineVerdict) {
	if !bytes.Contains(line, []byte(tokenCount)) && !bytes.Contains(line, []byte(compacted)) {
		return agenthook.NoContextUse, lineSkip
	}
	var l rolloutLine
	if json.Unmarshal(line, &l) != nil {
		return agenthook.NoContextUse, lineSkip
	}
	if l.Type == compacted {
		return agenthook.NoContextUse, lineStop
	}
	if l.Type != "event_msg" || l.Payload.Type != tokenCount || l.Payload.Info == nil {
		return agenthook.NoContextUse, lineSkip
	}
	return contextOf(l), lineStop
}

const (
	// tokenCount は、Codex が返答のたびと圧縮のあとに書く、量の知らせ（type event_msg の payload.type）。info の last_token_usage が最後の呼び出しの量、
	// model_context_window がそのモデルの文脈の大きさ。最初の知らせなど、info が null の物もある
	tokenCount = "token_count"
	// compacted は、Codex が会話を縮めたところに書く行の type（payload.replacement_history が縮めたあとの会話。そのあとの最初の返答までは、今の量が記録に無い）
	compacted = "compacted"
)

// contextOf は、量の知らせ l から今のコンテキストの量と上限を読む（上限が無ければ設定を調べる）。
// 量は last_token_usage の total_tokens（累積の total_token_usage ではない）。Codex の画面も、文脈の量はこれで測る（codex-rs の tui/src/token_usage.rs・tui/src/status/card.rs）。
// 圧縮の直後に Codex が出す知らせは、input_tokens が 0 でも total_tokens に縮めたあとの推定が入る（core/src/session/mod.rs）。
// キャッシュから読んだ分（cached_input_tokens）は、モデルの文脈に入るので引かない（Codex の画面と scripts/relay-log が引くのは、キャッシュに無かった分を見せるため）。
// 棒は量を上限で割っただけの占有率で、Codex の画面の残りの割合（決まった 12000 を引いて測る）とは合わせない
func contextOf(l rolloutLine) aiwire.ContextUse {
	used, window := l.Payload.Info.LastTokenUsage.TotalTokens, l.Payload.Info.ModelContextWindow
	if used <= 0 {
		return agenthook.NoContextUse
	}
	return aiwire.ContextUse{Used: used, AIScale: window}
}
