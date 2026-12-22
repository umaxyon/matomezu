package program

import "testing"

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
