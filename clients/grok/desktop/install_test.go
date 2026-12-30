package desktop

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// 先にプラグイン名を含む名前を案内し、確認が続くときだけ mcp.json の名前も案内する
func TestAllowText(t *testing.T) {
	var servers struct{ McpServers map[string]any }
	data, err := pluginFiles.ReadFile("plugin/mcp.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &servers); err != nil {
		t.Fatal(err)
	}
	if _, ok := servers.McpServers["matomezu-app"]; !ok || len(servers.McpServers) != 1 {
		t.Fatalf("unexpected MCP servers: %v", servers.McpServers)
	}
	for wakes, own := range map[bool][]string{
		false: {"\n1. To receive notices, add this to Command Allowlist", "\n2. Optional: ", "send a message in each joined conversation"},
		true:  {"\n1. Optional: ", "\n   If prompts persist, try the same entry", "\n2. Only if the AI asks to run the command below", "notices arrive once it is open"},
	} {
		text := allowText(wakes)
		for _, want := range append(own,
			"\n   "+WatchCommand+"\n", "MCP Allowlist", "\n   plugin-matomezu-matomezu-app:send_message\n",
			"\n   plugin-matomezu-matomezu-app:*\n", "without the plugin-matomezu- prefix", "terminalAllowlist", "mcpAllowlist",
			"\nIf a changed setting or a Grok Build update does not take effect, quit Grok Build and open it again",
		) {
			if !strings.Contains(text, want) {
				t.Errorf("wakes %v: missing %q in %s", wakes, want, text)
			}
		}
	}
}

func TestAppInstallAndRemove(t *testing.T) {
	a := App{t.TempDir()}
	if a.Exists() || a.Installed() {
		t.Fatal("an empty home has the app")
	}
	stale := filepath.Join(a.pluginDir(), "old.txt")
	if err := os.MkdirAll(a.pluginDir(), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(stale, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := a.Install(); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{".cursor-plugin/plugin.json", "mcp.json", "skills/matomezu-join/SKILL.md", "skills/matomezu-open/SKILL.md"} {
		if _, err := os.Stat(filepath.Join(a.pluginDir(), name)); err != nil {
			t.Error(err)
		}
	}
	if _, err := os.Stat(stale); err == nil {
		t.Error("a file of the old version stays")
	}
	if !a.Installed() || !a.hooks().Installed() {
		t.Error("not installed after Install")
	}
	if removed, err := a.Remove(); err != nil || !removed || a.Installed() {
		t.Errorf("Remove = %v, %v", removed, err)
	}
	if removed, err := a.Remove(); err != nil || removed {
		t.Errorf("second Remove = %v, %v", removed, err)
	}
}

func TestAppInstallLeavesUnreadableHooks(t *testing.T) {
	a := App{t.TempDir()}
	if err := os.MkdirAll(filepath.Dir(a.HooksPath()), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(a.HooksPath(), []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if a.Install() == nil {
		t.Error("Install accepted hooks it cannot read")
	}
	if _, err := os.Stat(a.pluginDir()); err == nil {
		t.Error("the plugin was put although the hooks were not")
	}
}

// 入れる前に訊く文は、書く 2 か所を見せる
func TestAskInstallShowsWhatItTouches(t *testing.T) {
	a := App{Home: t.TempDir()}
	for _, want := range []string{a.HooksPath(), a.pluginDir()} {
		if got := a.AskInstall(); !strings.Contains(got, want) {
			t.Errorf("%s is missing: %s", want, got)
		}
	}
}
