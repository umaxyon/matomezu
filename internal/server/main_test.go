package server

import (
	"os"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
)

// TestMain は、アクションを待つ秒数の標準を長くしてから流す。時間切れは実時間で数えるので、重いマシンで全体が止まった間に、ふだん数十ミリ秒のアクションが断られないようにする（時間切れそのものは internal/engine のテストが確かめる）
func TestMain(m *testing.M) {
	engine.DefaultTimeoutSec = 300
	os.Exit(m.Run())
}
