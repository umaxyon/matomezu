package server

// 常駐と画面の両方が持つ上限・既定・名前が、同じ値であること（画面の値は web/src のファイルから読む）

import (
	"encoding/json"
	"os"
	"regexp"
	"strconv"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// screenTexts は、web/src のファイル file で pattern に当たる所の、括弧で囲んだ文字を並び順に返す
func screenTexts(t *testing.T, file, pattern string) []string {
	t.Helper()
	b, err := os.ReadFile("../../web/src/" + file)
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(pattern).FindStringSubmatch(string(b))
	if m == nil {
		t.Fatalf("%s has nothing that matches %s", file, pattern)
	}
	return m[1:]
}

// screenNumbers は、screenTexts の当たった所を数で返す
func screenNumbers(t *testing.T, file, pattern string) []int {
	t.Helper()
	out := []int{}
	for _, s := range screenTexts(t, file, pattern) {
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

func TestDeveloperLogMaxIsTheScreensLimit(t *testing.T) {
	t.Parallel()
	if got := screenNumbers(t, "plugins/base/developer-log/hooks.tsx", `DEVELOPER_LOG_MAX = (\d+)`); got[0] != developerLogMax {
		t.Fatalf("DEVELOPER_LOG_MAX = %d, developerLogMax = %d", got[0], developerLogMax)
	}
}

func TestPaneNamesAreTheScreensNames(t *testing.T) {
	t.Parallel()
	for _, x := range []struct{ screen, resident string }{
		{"KEY_HEADER", paneKeyHeader}, {"PANE_INPUT_HEADER", paneInputHeader}, {"GRANT_META", paneMeta},
	} {
		if got := screenTexts(t, "host-client/pane.ts", `const `+x.screen+` = "([^"]+)"`); got[0] != x.resident {
			t.Errorf("%s = %q, want %q", x.screen, got[0], x.resident)
		}
	}
}

// 常駐が組むホストエイリアスは、画面が読み解く例（test/plugins/model-trial/host-aliases.json。読む側は同じフォルダの request.test.ts）と同じ
func TestHostAliasesAreTheOnesTheScreenReads(t *testing.T) {
	t.Parallel()
	b, err := os.ReadFile("../../test/plugins/model-trial/host-aliases.json")
	if err != nil {
		t.Fatal(err)
	}
	var hosts []struct{ HostID, Name, UserName, Alias string }
	if err := json.Unmarshal(b, &hosts); err != nil {
		t.Fatal(err)
	}
	if len(hosts) == 0 {
		t.Fatal("no hosts")
	}
	ps := &peerState{known: map[string]pairedHostRecord{}}
	for _, h := range hosts {
		ps.known[h.HostID] = pairedHostRecord{HostID: h.HostID, Name: h.Name, UserName: h.UserName}
	}
	got := ps.labelsLocked()
	for _, h := range hosts {
		if got[h.HostID] != h.Alias {
			t.Errorf("alias of %s = %q, want %q", h.HostID[:5], got[h.HostID], h.Alias)
		}
	}
}
