package program

import (
	"github.com/umaxyon/matomezu/clients/agentio"
	"os"
	"path/filepath"
	"testing"
)

func TestReadContextUse(t *testing.T) {
	path := filepath.Join(t.TempDir(), "transcript_full.jsonl")
	write := func(text string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(`{"type":"PLANNER_RESPONSE","input_tokens":14889,"output_tokens":190}
{"type":"PLANNER_RESPONSE","input_tokens":2501,"cache_read_tokens":12653,"output_tokens":100}
{"type":"GENERIC","output_tokens":500}
{"type":"PLANNER_RESPONSE","input_tokens":7}`)
	for value, want := range map[string]int64{"": 200000, "80%": 200000, "0.5M": 500000, "800K": 800000, "120000": 120000, "-1": 200000, "abc": 200000} {
		t.Setenv("AGY_CLI_AUTO_COMPACT_OVERRIDE", value)
		if got := ReadContextUse(path, os.Getenv); got != (agentio.ContextUse{Used: 15254, AIScale: want}) {
			t.Errorf("%s: %+v", value, got)
		}
	}
	for _, line := range []string{"", `{"type":"PLANNER_RESPONSE","input_tokens":-1,"output_tokens":3}`, `{"type":"PLANNER_RESPONSE"}`} {
		write(line + "\n")
		if got := ReadContextUse(path, os.Getenv); got != agentio.NoContextUse {
			t.Errorf("%s: %+v", line, got)
		}
	}
}
