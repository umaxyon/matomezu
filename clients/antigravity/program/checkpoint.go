package program

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// checkpointFile は、会話の成果物フォルダの中で、最後に参加文を渡し直した CHECKPOINT の step_index を書き留めるファイル
const checkpointFile = ".matomezu-checkpoint"

// LatestCheckpoint は、Antigravity の transcript（transcript_full.jsonl 等）から、最新の CHECKPOINT 行の step_index を読む（無ければ ok=false）
func LatestCheckpoint(transcriptPath string) (int, bool) {
	if transcriptPath == "" {
		return 0, false
	}
	found := false
	idx := 0
	agentio.ScanBackward(transcriptPath, func(line []byte) bool {
		var step struct {
			Type      string `json:"type"`
			StepIndex *int   `json:"step_index"`
		}
		if json.Unmarshal(line, &step) != nil || step.Type != "CHECKPOINT" {
			return false
		}
		if step.StepIndex != nil && *step.StepIndex >= 0 {
			idx = *step.StepIndex
			found = true
			return true
		}
		return false
	})
	return idx, found
}

// NewCheckpoint は、transcriptPath に artifactDir で最後に記録したより新しい CHECKPOINT があれば、その step_index と true を返す
func NewCheckpoint(artifactDir, transcriptPath string) (int, bool) {
	idx, ok := LatestCheckpoint(transcriptPath)
	if !ok {
		return 0, false
	}
	last := -1
	if artifactDir != "" {
		if b, err := os.ReadFile(filepath.Join(artifactDir, checkpointFile)); err == nil {
			if n, err := strconv.Atoi(strings.TrimSpace(string(b))); err == nil {
				last = n
			}
		}
	}
	if idx <= last {
		return 0, false
	}
	return idx, true
}

// RememberCheckpoint は、参加文を渡し直した CHECKPOINT の step_index を artifactDir に書き留める
func RememberCheckpoint(artifactDir string, stepIndex int) {
	if artifactDir == "" || stepIndex < 0 {
		return
	}
	_ = os.WriteFile(filepath.Join(artifactDir, checkpointFile), []byte(strconv.Itoa(stepIndex)), 0o600)
}
