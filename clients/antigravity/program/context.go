package program

import (
	"encoding/json"
	"regexp"
	"strconv"
	"strings"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// ReadContextUse は、Antigravity CLI 1.6.2 の transcript_full.jsonl の最後の応答を読む。
// input_tokens はキャッシュから読んだ分を含まない。応答以外の行と書きかけの末尾は飛ばす。
func ReadContextUse(path string, getenv func(string) string) aiwire.ContextUse {
	var use aiwire.ContextUse
	agentio.ScanBackward(path, func(line []byte) bool {
		var step struct {
			Type   string `json:"type"`
			Input  *int64 `json:"input_tokens"`
			Read   int64  `json:"cache_read_tokens"`
			Output int64  `json:"output_tokens"`
		}
		if json.Unmarshal(line, &step) != nil || step.Type != "PLANNER_RESPONSE" {
			return false
		}
		if step.Input != nil && *step.Input >= 0 && step.Read >= 0 && step.Output >= 0 {
			use = agenthook.WithScale(*step.Input+step.Read+step.Output, compactOverride(getenv("AGY_CLI_AUTO_COMPACT_OVERRIDE")))
		}
		return true
	})
	return use
}

// CLI の /context が案内するトークン数、K・M 表記。割合指定は、記録にモデル容量が無く換算できない。
var compactAmount = regexp.MustCompile(`^([0-9]+(?:\.[0-9]+)?)([KM]?)$`)

func compactOverride(value string) int64 {
	m := compactAmount.FindStringSubmatch(strings.ToUpper(strings.TrimSpace(value)))
	if m == nil {
		return 0
	}
	n, err := strconv.ParseFloat(m[1], 64)
	if err != nil {
		return 0
	}
	switch m[2] {
	case "K":
		n *= 1000
	case "M":
		n *= 1000000
	}
	if n != float64(int64(n)) {
		return 0
	}
	return int64(n)
}
