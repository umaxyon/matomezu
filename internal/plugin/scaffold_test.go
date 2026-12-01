package plugin

import (
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"testing"
)

func TestScaffoldWritesProjectWithIDAndAPIVersion(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "hello")
	written, err := Scaffold(dir, "@someone/hello")
	if err != nil {
		t.Fatal(err)
	}
	slices.Sort(written)
	want := []string{".gitignore", "bunfig.toml", "index.ts", "matomezu.json", "messages.ts", "package.json", "test/plugin.test.ts", "tsconfig.json", "ui.tsx"}
	if !slices.Equal(written, want) {
		t.Fatalf("written %v, want %v", written, want)
	}
	// 書いた matomezu.json は、ホストがそのまま読める
	m, err := readManifest(dir)
	if err != nil {
		t.Fatal(err)
	}
	if m.ID != "@someone/hello" || m.PluginAPI != APIVersion {
		t.Fatalf("manifest %+v", m)
	}
	var pkg struct {
		DevDependencies map[string]string `json:"devDependencies"`
	}
	text, _ := os.ReadFile(filepath.Join(dir, "package.json"))
	if err := json.Unmarshal(text, &pkg); err != nil {
		t.Fatal(err)
	}
	if got := pkg.DevDependencies["matomezu"]; got != "npm:@matomezu/plugin-sdk@^"+APIVersion {
		t.Fatalf("matomezu dependency %q", got)
	}
}

func TestScaffoldRefusesNonEmptyFolderAndBadID(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "x"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := Scaffold(dir, "hello"); err == nil {
		t.Fatal("wrote into a folder that is not empty")
	}
	if _, err := Scaffold(filepath.Join(t.TempDir(), "a"), "a:b"); err == nil {
		t.Fatal("took an id with a colon")
	}
}

// 雛形が埋める名前は ID と APIVersion だけ（test/scripts/plugin-sdk.test.ts が同じ 2 つを埋めて確かめるため）
func TestScaffoldUsesOnlyKnownValues(t *testing.T) {
	field := regexp.MustCompile(`\{\{[^}]*\}\}`)
	err := fs.WalkDir(scaffoldFiles, "scaffold", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		text, _ := scaffoldFiles.ReadFile(path)
		for _, f := range field.FindAllString(string(text), -1) {
			if f != "{{.ID}}" && f != "{{.APIVersion}}" {
				t.Errorf("%s uses %s", path, f)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}
