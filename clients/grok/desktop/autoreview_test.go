package desktop

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestAutoReviewDecoration(t *testing.T) {
	t.Parallel()
	const (
		alone = `{"authId":"a","enterprise":false,"teamIds":[]}`
		plain = `{"commitAttributionMessage":"enabled","prAttributionMessage":"enabled","readLintsEnabled":false,"searchConversationsEnabled":true,"smartModeClassifierAutoModeEnabled":true}`
	)
	for _, c := range []struct {
		name, run, account, permissions string // 空ならファイルを置かない
		want                            string
	}{
		{"auto review", `{"mode":"smart_auto"}`, alone, "", plain},
		{"auto review in the sandbox", `{"mode":"smart_auto_with_sandbox","webSearchToolEnabled":true}`, alone, "", plain},
		{"what the user turned off", `{"mode":"smart_auto","webSearchToolEnabled":false,"webFetchToolEnabled":false,"attributeCommitsToAgent":false,"attributePRsToAgent":false}`, alone, "",
			`{"commitAttributionMessage":"","prAttributionMessage":"","readLintsEnabled":false,"searchConversationsEnabled":true,"smartModeClassifierAutoModeEnabled":true,"webFetchEnabled":false,"webSearchEnabled":false}`},
		{"another mode", `{"mode":"yolo_with_sandbox"}`, alone, "", "null"},
		{"an unknown mode", `{"mode":"smart_auto_next"}`, alone, "", "null"},
		{"no mode", `{}`, alone, "", "null"},
		{"no run settings", "", alone, "", "null"},
		{"broken run settings", `{"mode":"smart_auto"`, alone, "", "null"},
		{"a setting of an unknown shape", `{"mode":"smart_auto","webSearchToolEnabled":"off"}`, alone, "", "null"},
		{"in a team", `{"mode":"smart_auto"}`, `{"teamIds":[7]}`, "", "null"},
		{"teams not known", `{"mode":"smart_auto"}`, `{}`, "", "null"},
		{"no account", `{"mode":"smart_auto"}`, "", "", "null"},
		{"a permissions file", `{"mode":"smart_auto"}`, alone, `{}`, "null"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			home, appData := t.TempDir(), t.TempDir()
			for path, text := range map[string]string{
				filepath.Join(appData, "Cursor", "molten", "run-modes.json"):      c.run,
				filepath.Join(appData, "Cursor", "molten", "hosted-account.json"): c.account,
				filepath.Join(home, ".cursor", "permissions.json"):                c.permissions,
			} {
				if text == "" {
					continue
				}
				if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			if raw, _ := json.Marshal(AutoReviewDecoration(home, appData)); string(raw) != c.want {
				t.Errorf("decoration = %s, want %s", raw, c.want)
			}
		})
	}
}

func TestMoltenDir(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ system, home, appData, want string }{
		{"windows", "h", "a", filepath.Join("a", "Cursor", "molten")},
		{"windows", "h", "", filepath.Join("h", "AppData", "Roaming", "Cursor", "molten")},
		{"darwin", "h", "", filepath.Join("h", "Library", "Application Support", "Cursor", "molten")},
		{"linux", "h", "", ""},
		{"darwin", "", "", ""},
	} {
		if got := moltenDir(c.system, c.home, c.appData); got != c.want {
			t.Errorf("%+v: %q", c, got)
		}
	}
}
