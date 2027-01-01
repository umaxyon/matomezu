package desktop

import (
	"os"
	"path/filepath"
	"testing"
)

func putFile(t *testing.T, path, data string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(data), 0o600); err != nil {
		t.Fatal(err)
	}
}

// 実物で確かめた OS でだけ、画面の並びを読み書きする
func TestAllowlistOnlyWhereProven(t *testing.T) {
	for system, want := range map[string]bool{"darwin": true, "windows": false, "linux": false} {
		if _, ok := (App{t.TempDir()}).Allowlist(system); ok != want {
			t.Errorf("%s: %v", system, ok)
		}
	}
}

// 保存ファイルが無い・許可を permissions.json で管理している・形が分からないときは、書けない様子にする
func TestAllowlistState(t *testing.T) {
	for name, c := range map[string]struct {
		settings, permissions string
		want                  AllowState
	}{
		"no settings file":        {"", "", AllowUnknown},
		"asks every time":         {`{"mode":"ask_every_time"}`, "", AllowUnknown},
		"protects MCP tools":      {`{"mcpToolsProtection":true}`, "", AllowUnknown},
		"no entries":              {`{"mode":"yolo"}`, "", AllowNone},
		"other entries":           {`{"mcpAllowlist":["other:*"],"glassSeen":{"mcpAllowlist":["plugin-matomezu-matomezu-app:*"]}}`, "", AllowNone},
		"some tools":              {`{"mcpAllowlist":["plugin-matomezu-matomezu-app:view"]}`, "", AllowSome},
		"the short name":          {`{"mcpAllowlist":["matomezu-app:*"]}`, "", AllowSome},
		"all tools":               {`{"mcpAllowlist":["plugin-matomezu-matomezu-app:*"]}`, "", AllowAll},
		"unknown shape":           {`{"mcpAllowlist":"x"}`, "", AllowUnknown},
		"listed in the file":      {`{}`, `{"mcpAllowlist":[]}`, AllowUnknown},
		"the file sets the mode":  {`{}`, `{"approvalMode":"allowlist"}`, AllowUnknown},
		"the file lists commands": {`{}`, `{"terminalAllowlist":["ls"]}`, AllowNone},
		"the file is unreadable":  {`{}`, `{"mcpAllowlist": // x`, AllowUnknown},
	} {
		t.Run(name, func(t *testing.T) {
			a := App{t.TempDir()}
			l, _ := a.Allowlist("darwin")
			putFile(t, filepath.Join(filepath.Dir(l.list.Path), "hosted-account.json"), `{"teamIds":[]}`)
			if c.settings != "" {
				putFile(t, l.list.Path, c.settings)
			}
			if c.permissions != "" {
				putFile(t, filepath.Join(a.Home, ".cursor", "permissions.json"), c.permissions)
			}
			if got := l.State(); got != c.want {
				t.Errorf("%v, want %v", got, c.want)
			}
		})
	}
}

// チームのアカウントと、チームか分からないアカウントでは、管理者の設定が優先されるので書かない
func TestAllowlistStateWithTeam(t *testing.T) {
	for account, want := range map[string]AllowState{`{"teamIds":[]}`: AllowNone, `{"teamIds":[1]}`: AllowUnknown, `{}`: AllowUnknown} {
		l, _ := (App{t.TempDir()}).Allowlist("darwin")
		putFile(t, l.list.Path, `{}`)
		putFile(t, filepath.Join(filepath.Dir(l.list.Path), "hosted-account.json"), account)
		if got := l.State(); got != want {
			t.Errorf("%s: %v, want %v", account, got, want)
		}
	}
}

// アプリか daemon のどちらかが居れば開いている。Cursor のエディタと、名前の似た物は数えない
func TestOpenIn(t *testing.T) {
	for names, want := range map[string]bool{
		"/Applications/Grok Build.app/Contents/MacOS/Cursor\n":                             true,
		"/bin/zsh\ngrok-agents\n":                                                          true,
		"/Applications/Cursor.app/Contents/MacOS/Cursor\n":                                 false,
		"/System/x/CursorUIViewService.xpc/Contents/MacOS/CursorUIViewService\n/bin/zsh\n": false,
	} {
		if got := openIn(names); got != want {
			t.Errorf("%q: %v", names, got)
		}
	}
}
