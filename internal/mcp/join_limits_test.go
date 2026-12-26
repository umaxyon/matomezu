package mcp

// join が使う上限が、画面の参加のアクションの上限と同じ値であること（画面の値は web/src のファイルから読む）

import (
	"fmt"
	"os"
	"regexp"
	"strings"
	"testing"
)

func TestJoinLimitsAreTheScreensLimits(t *testing.T) {
	t.Parallel()
	screen := func(file, name string) string {
		b, err := os.ReadFile("../../web/src/" + file)
		if err != nil {
			t.Fatal(err)
		}
		m := regexp.MustCompile(name + ` = (\d+)`).FindStringSubmatch(string(b))
		if m == nil {
			t.Fatalf("%s has no number %s", file, name)
		}
		return m[1]
	}
	if got := screen("plugins/base/participant/join-actions.ts", "MODEL_NAME_MAX"); got != fmt.Sprint(modelNameMax) {
		t.Errorf("MODEL_NAME_MAX = %s, modelNameMax = %d", got, modelNameMax)
	}
	text := fmt.Sprint(joinSchema["properties"].(map[string]any)["workroom"])
	if want := "up to " + screen("plugins/base/participant/workroom.ts", "WORKROOM_NAME_MAX") + " characters"; !strings.Contains(text, want) {
		t.Errorf("join tells the workroom's name otherwise than %q: %s", want, text)
	}
}
