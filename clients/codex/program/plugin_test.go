package program

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// 有効な登録がある家だけで、同じ版に本体がそろっているかを見る
func TestCheckRunPlugin(t *testing.T) {
	const enabled = "[plugins.'matomezu@matomezu']\nenabled = true # active\n"
	const registered = enabled + "[marketplaces.matomezu]\nsource = '/src'\n"
	for _, c := range []struct {
		name, config, want string
		files              []string
	}{
		{"no config", "", "", nil},
		{"marketplace only", "[marketplaces.matomezu]\nsource = '/src'", "", nil},
		{"disabled", "[plugins.'matomezu@matomezu']\nenabled = false", "", nil},
		{"missing", enabled, "matomezu plugin install codex", nil},
		{"missing marketplace", enabled, "matomezu plugin install codex", []string{"1/.codex-plugin/plugin.json"}},
		{"split", registered, "codex plugin add matomezu@matomezu", []string{"1/.codex-plugin/plugin.json", "2/.mcp.json"}},
		{"complete", enabled, "", []string{"1/.codex-plugin/plugin.json", "2/.codex-plugin/plugin.json", "2/.mcp.json"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			home := t.TempDir()
			t.Setenv("CODEX_HOME", home)
			if c.config != "" {
				if err := os.WriteFile(filepath.Join(home, "config.toml"), []byte(c.config), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			for _, file := range c.files {
				path := filepath.Join(home, "plugins", "cache", "matomezu", "matomezu", file)
				if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte("{}"), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			err := CheckRunPlugin()
			if c.want == "" && err != nil || c.want != "" && (err == nil || !strings.Contains(err.Error(), c.want)) {
				t.Errorf("got %v, want %q", err, c.want)
			}
		})
	}
}

// 登録先は登録元の項目から読み、項目が無い一覧（Windows の Codex で出る）では root を読む。手元のフォルダでない登録元は、root があっても答えない
func TestMarketplacePath(t *testing.T) {
	const other = `{"name":"openai-curated","root":"/home/u/.codex/.tmp/plugins"}`
	for _, c := range []struct {
		name, data, path string
		found            bool
	}{
		{"local", `{"marketplaces":[` + other + `,{"name":"matomezu","root":"/r","marketplaceSource":{"sourceType":"local","source":"/s"}}]}`, "/s", true},
		{"no source", `{"marketplaces":[` + other + `,{"name":"matomezu","root":"C:\\Users\\u\\matomezu\\clients\\codex"}]}`, `C:\Users\u\matomezu\clients\codex`, true},
		{"git", `{"marketplaces":[{"name":"matomezu","root":"/r","marketplaceSource":{"sourceType":"git","source":"https://example.com/m.git"}}]}`, "", true},
		{"not registered", `{"marketplaces":[` + other + `]}`, "", false},
	} {
		path, found, err := MarketplacePath([]byte(c.data))
		if err != nil || path != c.path || found != c.found {
			t.Errorf("%s: %q %v %v, want %q %v", c.name, path, found, err, c.path, c.found)
		}
	}
}
