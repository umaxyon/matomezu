package program

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// writeSettings は、試しの利用者の設定のフォルダに opencode の設定 files（ファイル名と中身）を置き、フォルダを返す
func writeSettings(t *testing.T, files map[string]string) string {
	t.Helper()
	config := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", config)
	dir := filepath.Join(config, "opencode")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	for name, text := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

// 開けない設定は、残っているかもしれないファイルには入れ、入っているとはしない（ここではフォルダを置いて、読むのを失敗させる）
func TestUnreadableSettingsMayHaveThePlugin(t *testing.T) {
	dir := writeSettings(t, nil)
	file := filepath.Join(dir, "opencode.json")
	if err := os.Mkdir(file, 0o755); err != nil {
		t.Fatal(err)
	}
	if got := Files(); !slices.Equal(got, []string{file}) {
		t.Errorf("files %q, want %q", got, file)
	}
	if Installed() {
		t.Error("installed, though the settings could not be opened")
	}
}

// 外すコマンドは、設定にある書き方のとおりに名指す。似た名前の部品・コメント・ほかの所にある名前は、matomezu のプラグインとしない
func TestRemoveListedNamesTheRowsAsWritten(t *testing.T) {
	bare := []string{Package}
	cases := []struct {
		name  string
		files map[string]string
		specs []string // 外すコマンドが名指す物
		in    []string // 行があるファイル
	}{
		{name: "no settings", specs: bare},
		{name: "without a version", files: map[string]string{"opencode.json": `{"plugins":["a@1.0.0","matomezu-opencode"]}`}, specs: bare, in: []string{"opencode.json"}},
		{name: "with a version, comments and trailing commas", files: map[string]string{"opencode.jsonc": "{\n // mine: \"x\", ]\n \"url\": \"https://example.invalid/*a\", /* , */\n \"plugins\": [\n  \"a\\\"//b\",\n  \"matomezu-opencode@0.4.0\", // last\n ],\n}\n"}, specs: []string{"matomezu-opencode@0.4.0"}, in: []string{"opencode.jsonc"}},
		{name: "with settings of its own", files: map[string]string{"opencode.json": `{"plugins":[{"package":"matomezu-opencode@latest","options":{"a":1}},{"other":1},7]}`}, specs: []string{"matomezu-opencode@latest"}, in: []string{"opencode.json"}},
		{name: "in both files", files: map[string]string{"opencode.json": `{"plugins":["matomezu-opencode@1.0.0"]}`, "opencode.jsonc": `{"plugins":["matomezu-opencode@1.0.0","matomezu-opencode"]}`}, specs: []string{"matomezu-opencode@1.0.0", Package}, in: []string{"opencode.json", "opencode.jsonc"}},
		{name: "under the plugin key", files: map[string]string{"opencode.json": `{"plugin":[["matomezu-opencode@1.0.0",{}]]}`}, specs: []string{"matomezu-opencode@1.0.0"}, in: []string{"opencode.json"}},
		{name: "only similar names", files: map[string]string{"opencode.jsonc": "{\n // matomezu-opencode\n \"plugins\": [\"matomezu-opencode-extra@1.0.0\", \"@me/matomezu-opencode\", \"./matomezu-opencode\"],\n \"model\": \"matomezu-opencode\"\n}"}, specs: bare},
		{name: "broken, with the name in it", files: map[string]string{"opencode.json": `{"plugins":["matomezu-opencode@1.0.0"`}, specs: bare, in: []string{"opencode.json"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			dir := writeSettings(t, c.files)
			var specs []string
			for _, command := range RemoveListed() {
				if got := strings.Join(command[:3], " "); got != "opencode plugin remove" || len(command) != 4 {
					t.Fatalf("command %q", command)
				}
				specs = append(specs, command[3])
			}
			if !slices.Equal(specs, c.specs) {
				t.Errorf("removes %q, want %q", specs, c.specs)
			}
			var in []string
			for _, f := range Files() {
				in = append(in, strings.TrimPrefix(f, dir+string(filepath.Separator)))
			}
			if !slices.Equal(in, c.in) || Installed() != (len(c.in) > 0) {
				t.Errorf("in %q (installed %v), want %q", in, Installed(), c.in)
			}
		})
	}
}
