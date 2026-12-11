package server

import (
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// MCP が AI に見せるアクションを待つ秒数（aiwire）は、ホストのエンジンが待つ秒数と同じ（engine は aiwire を読めないので、両方を読めるここで見張る）
func TestPerformTimeoutsMatchTheEngine(t *testing.T) {
	t.Parallel()
	if aiwire.PerformTimeoutMax != engine.MaxTimeoutSec || aiwire.PerformTimeoutDefault != engine.DefaultTimeoutSec {
		t.Fatalf("aiwire %d/%d, engine %d/%d", aiwire.PerformTimeoutDefault, aiwire.PerformTimeoutMax, engine.DefaultTimeoutSec, engine.MaxTimeoutSec)
	}
}
