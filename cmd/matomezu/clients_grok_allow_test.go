package main

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	grokdesktop "github.com/umaxyon/matomezu/clients/grok/desktop"
)

// testGrokAllows は、保存ファイルの中身が settings のアプリ。opens は、開いているかを見るたびの答え（尽きたら閉じている）
func testGrokAllows(t *testing.T, settings string, opens ...bool) (grokAllows, func() string) {
	t.Helper()
	home := t.TempDir()
	path := filepath.Join(home, "Library", "Application Support", "Cursor", "molten", "run-modes.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(settings), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(filepath.Dir(path), "hosted-account.json"), []byte(`{"teamIds":[]}`), 0o644); err != nil {
		t.Fatal(err)
	}
	list, usable := grokdesktop.App{Home: home}.Allowlist("darwin")
	open := func() (bool, error) {
		if len(opens) == 0 {
			return false, nil
		}
		now := opens[0]
		opens = opens[1:]
		return now, nil
	}
	return grokAllows{list: list, usable: usable, open: open}, func() string {
		data, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		return strings.Join(strings.Fields(string(data)), "")
	}
}

// 許可は、訊いてから、アプリが閉じている間だけ足す。断ったか飛ばしたら、何も書かずに手で足す手順を伝える
func TestGrokAllowsOffer(t *testing.T) {
	const none, all = `{"mcpAllowlist":["other:x"]}`, `{"mcpAllowlist":["other:x","plugin-matomezu-matomezu-app:*"]}`
	allowed := grokdesktop.AllowedText + "\n" + grokdesktop.AllowedNextText
	ask, quit := grokdesktop.AllowAsk, grokdesktop.QuitToAllowAsk
	for name, c := range map[string]struct {
		settings        string
		opens           []bool
		answers         []bool
		wantAsked       []string
		want, wantSaved string
	}{
		"closed":             {none, nil, []bool{true}, []string{ask}, allowed, all},
		"refused":            {none, nil, []bool{false}, []string{ask}, grokdesktop.AllowText(), none},
		"open, then closed":  {none, []bool{true}, []bool{true, true}, []string{ask, quit}, allowed, all},
		"still open":         {none, []bool{true, true}, []bool{true, true, true}, []string{ask, quit, quit}, allowed, all},
		"open, skipped":      {none, []bool{true}, []bool{true, false}, []string{ask, quit}, grokdesktop.AllowText(), none},
		"already allowed":    {all, nil, nil, nil, grokdesktop.AllowedNextText, all},
		"allowed some tools": {`{"mcpAllowlist":["plugin-matomezu-matomezu-app:view"]}`, nil, nil, nil, grokdesktop.AllowText(), `{"mcpAllowlist":["plugin-matomezu-matomezu-app:view"]}`},
		"unknown shape":      {`{"mcpAllowlist":{}}`, nil, nil, nil, grokdesktop.AllowText(), `{"mcpAllowlist":{}}`},
	} {
		t.Run(name, func(t *testing.T) {
			g, saved := testGrokAllows(t, c.settings, c.opens...)
			var asked []string
			got := g.offer(func(question string) bool {
				asked = append(asked, question)
				return c.answers[len(asked)-1]
			})
			if got != c.want || !slices.Equal(asked, c.wantAsked) || saved() != c.wantSaved {
				t.Errorf("asked %q, saved %s, told %s", asked, saved(), got)
			}
		})
	}
	if got := (grokAllows{}).offer(nil); got != grokdesktop.AllowText() {
		t.Errorf("an OS not tried: %s", got)
	}
}

// 開いているかが分からなければ書かない
func TestGrokAllowsUnknownOpen(t *testing.T) {
	const none = `{"mcpAllowlist":[]}`
	g, saved := testGrokAllows(t, none)
	g.open = func() (bool, error) { return false, errors.New("no ps") }
	if got := g.offer(func(string) bool { return true }); got != grokdesktop.AllowText() || saved() != none {
		t.Errorf("saved %s, told %s", saved(), got)
	}
}

// 外すときは、アプリが閉じてから matomezu の許可だけを消し、消せなければ利用者が消す所を伝える
func TestGrokAllowsForget(t *testing.T) {
	const own = `{"mcpAllowlist":["plugin-matomezu-matomezu-app:*","other:x"]}`
	g, saved := testGrokAllows(t, own, true)
	if got := g.forget(func(string) bool { return false }); len(got) != 1 || !strings.Contains(got[0], "the app is open") || saved() != own {
		t.Errorf("skipped: %q, saved %s", got, saved())
	}
	g, saved = testGrokAllows(t, own, true)
	if got := g.forget(func(string) bool { return true }); !slices.Equal(got, []string{grokdesktop.AllowsRemovedText}) || saved() != `{"mcpAllowlist":["other:x"]}` {
		t.Errorf("removed: %q, saved %s", got, saved())
	}
	if got := g.forget(nil); got != nil {
		t.Errorf("again: %q", got)
	}
}
