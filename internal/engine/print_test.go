package engine

import (
	"os"
	"testing"
)

// 埋め込んだ engine.js の印は、その中身の印（sha256 の頭 12 桁）
func TestPrintIsThePrintOfTheEmbeddedEngine(t *testing.T) {
	t.Parallel()
	b, err := os.ReadFile("engine.js")
	if err != nil {
		t.Fatal(err)
	}
	if got, want := Print(), PrintOf(b); got != want || len(got) != 12 {
		t.Errorf("Print() = %q, want %q", got, want)
	}
}
