package program

import (
	"encoding/json"
	"os"
	"regexp"
	"strings"
	"testing"
)

// 外すコマンドが名指すパッケージは、プラグインの package.json の名前
func TestRemoveNamesThePackage(t *testing.T) {
	b, err := os.ReadFile("../package.json")
	if err != nil {
		t.Fatal(err)
	}
	var p struct {
		Name string `json:"name"`
	}
	if err := json.Unmarshal(b, &p); err != nil {
		t.Fatal(err)
	}
	if p.Name != Package {
		t.Errorf("package.json name %q, want %q", p.Name, Package)
	}
}

// プラグイン（../matomezu.ts）が matomezu に入れる環境変数と、AI に伝える外すコマンドと立て直す操作は、ここの PluginRootEnv・ClearEnv・ClearableEnv・WatchEndedEnv・Remove・RestartFix と同じ
func TestPluginUsesTheSameEnvAndRemove(t *testing.T) {
	b, err := os.ReadFile("../matomezu.ts")
	if err != nil {
		t.Fatal(err)
	}
	find := func(name string) string {
		m := regexp.MustCompile(`(?m)^const ` + name + ` =\s+"([^"]*)"$`).FindSubmatch(b)
		if m == nil {
			t.Fatalf("matomezu.ts has no const %s", name)
		}
		return string(m[1])
	}
	if got := find("PLUGIN_ROOT_ENV"); got != PluginRootEnv {
		t.Errorf("PLUGIN_ROOT_ENV %q, want %q", got, PluginRootEnv)
	}
	if got := find("CLEAR_ENV"); got != ClearEnv {
		t.Errorf("CLEAR_ENV %q, want %q", got, ClearEnv)
	}
	if got := find("CLEARABLE_ENV"); got != ClearableEnv {
		t.Errorf("CLEARABLE_ENV %q, want %q", got, ClearableEnv)
	}
	if got := find("WATCH_ENDED_ENV"); got != WatchEndedEnv {
		t.Errorf("WATCH_ENDED_ENV %q, want %q", got, WatchEndedEnv)
	}
	if got := find("RESTART_FIX"); got != RestartFix {
		t.Errorf("RESTART_FIX %q, want %q", got, RestartFix)
	}
	if got, want := find("REMOVE"), strings.Join(Remove[0], " "); got != want || len(Remove) != 1 {
		t.Errorf("REMOVE %q, want %q", got, want)
	}
}
