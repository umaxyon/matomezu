package server

// 常駐と画面の両方が持つ上限と既定が、同じ値であること（画面の値は web/src のファイルから読む）

import (
	"os"
	"regexp"
	"strconv"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// screenNumbers は、web/src のファイル file で pattern に当たる所の、括弧で囲んだ数を並び順に返す
func screenNumbers(t *testing.T, file, pattern string) []int {
	t.Helper()
	b, err := os.ReadFile("../../web/src/" + file)
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(pattern).FindStringSubmatch(string(b))
	if m == nil {
		t.Fatalf("%s has nothing that matches %s", file, pattern)
	}
	out := []int{}
	for _, s := range m[1:] {
		n, err := strconv.Atoi(s)
		if err != nil {
			t.Fatal(err)
		}
		out = append(out, n)
	}
	return out
}

func TestRallyLimitIsTheScreensLimit(t *testing.T) {
	t.Parallel()
	got := screenNumbers(t, "plugins/network/pairing.ts", `PAIRED_HOST_RALLY_LIMIT = \{ default: (\d+), min: (\d+), max: (\d+) \}`)
	if got[0] != rallyLimitDefault || got[1] != rallyLimitMin || got[2] != rallyLimitMax {
		t.Fatalf("PAIRED_HOST_RALLY_LIMIT = %v, rallyLimit = %d (%d to %d)", got, rallyLimitDefault, rallyLimitMin, rallyLimitMax)
	}
}

func TestAdeWorkspaceMaxIsTheScreensLimit(t *testing.T) {
	t.Parallel()
	if got := screenNumbers(t, "plugins/base/participant/ai-ui.ts", `ADE_WORKSPACE_MAX = (\d+)`); got[0] != aiwire.AdeWorkspaceMax {
		t.Fatalf("ADE_WORKSPACE_MAX = %d, AdeWorkspaceMax = %d", got[0], aiwire.AdeWorkspaceMax)
	}
}

func TestWorkroomNameMaxIsTheScreensLimit(t *testing.T) {
	t.Parallel()
	if got := screenNumbers(t, "plugins/base/participant/workroom.ts", `WORKROOM_NAME_MAX = (\d+)`); got[0] != workroomNameMax {
		t.Fatalf("WORKROOM_NAME_MAX = %d, workroomNameMax = %d", got[0], workroomNameMax)
	}
}
