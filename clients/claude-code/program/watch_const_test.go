package program

import (
	"os"
	"regexp"
	"strconv"
	"testing"
)

// mod（../hooks/watch.ts）が立て直さない終わりの値は、ここの ModUnneededExit と同じ
func TestModKnowsTheUnneededExit(t *testing.T) {
	b, err := os.ReadFile("../hooks/watch.ts")
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`(?m)^const WATCH_UNNEEDED = (\d+)$`).FindSubmatch(b)
	if m == nil {
		t.Fatal("watch.ts has no const WATCH_UNNEEDED")
	}
	if got := string(m[1]); got != strconv.Itoa(ModUnneededExit) {
		t.Errorf("WATCH_UNNEEDED %s, want %d", got, ModUnneededExit)
	}
}
