package program

import (
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
)

func writeAllows(t *testing.T, f AllowFile, data string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(f.Path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(f.Path, []byte(data), 0o640); err != nil {
		t.Fatal(err)
	}
}

func readAllows(t *testing.T, f AllowFile) string {
	t.Helper()
	data, err := os.ReadFile(f.Path)
	if err != nil {
		t.Fatal(err)
	}
	return strings.Join(strings.Fields(string(data)), "")
}

// 許可は足りない物だけを足し、外すときは matomezu のプラグインの物だけを消す。ほかの項目・大きな数・知らない形の許可はそのまま残す
func TestAllowFileAddRemove(t *testing.T) {
	f := SharedAllows(t.TempDir())
	allows := Allows([]string{"view", "perform"})
	if !slices.Equal(allows, []string{"mcp(matomezu_matomezu/view)", "mcp(matomezu_matomezu/perform)"}) {
		t.Fatalf("Allows: %v", allows)
	}
	writeAllows(t, f, `{"plugins":{"a":{"n":12345678901234567890}},"userSettings":{"globalPermissionGrants":{"allow":["mcp(matomezu/join)",{"x":1},"mcp(matomezu_matomezu/view)"],"deny":["mcp(matomezu_matomezu/show)"]},"other":"<a>"}}`)
	missing, err := f.Missing(allows)
	if err != nil || !slices.Equal(missing, allows[1:]) {
		t.Fatalf("Missing: %v %v", missing, err)
	}
	if err := f.Add(allows); err != nil {
		t.Fatal(err)
	}
	const rest = `],"deny":["mcp(matomezu_matomezu/show)"]},"other":"<a>"}}`
	const head = `{"plugins":{"a":{"n":12345678901234567890}},"userSettings":{"globalPermissionGrants":{"allow":["mcp(matomezu/join)",{"x":1}`
	if got := readAllows(t, f); got != head+`,"mcp(matomezu_matomezu/view)","mcp(matomezu_matomezu/perform)"`+rest {
		t.Fatalf("Add: %s", got)
	}
	if st, _ := os.Stat(f.Path); runtime.GOOS != "windows" && st.Mode().Perm() != 0o640 {
		t.Fatalf("mode %v", st.Mode())
	}
	if removed, err := f.Remove(); err != nil || !removed {
		t.Fatalf("Remove: %v %v", removed, err)
	}
	if got := readAllows(t, f); got != head+rest {
		t.Fatalf("Remove: %s", got)
	}
	if removed, err := f.Remove(); err != nil || removed {
		t.Fatalf("Remove again: %v %v", removed, err)
	}
	if left, _ := filepath.Glob(f.Path + ".*"); len(left) != 0 {
		t.Fatalf("left %v", left)
	}
}

// 設定が無ければ途中の項目ごと作り、外すだけのときは作らない
func TestAllowFileMissing(t *testing.T) {
	f := SharedAllows(t.TempDir())
	if removed, err := f.Remove(); err != nil || removed {
		t.Fatalf("Remove: %v %v", removed, err)
	}
	if _, err := os.Stat(f.Path); err == nil {
		t.Fatal("made the settings to remove from them")
	}
	if err := f.Add(Allows([]string{"view"})); err != nil {
		t.Fatal(err)
	}
	if got := readAllows(t, f); got != `{"userSettings":{"globalPermissionGrants":{"allow":["mcp(matomezu_matomezu/view)"]}}}` {
		t.Fatalf("Add: %s", got)
	}
}

// CLI だけが読む設定にある許可も消す
func TestCLIAllowsRemove(t *testing.T) {
	f := CLIAllows(t.TempDir())
	writeAllows(t, f, `{"permissions":{"allow":["mcp(matomezu/join)","mcp(matomezu_matomezu/view)"]},"trustedWorkspaces":["/w"]}`)
	if removed, err := f.Remove(); err != nil || !removed {
		t.Fatalf("Remove: %v %v", removed, err)
	}
	if got := readAllows(t, f); got != `{"permissions":{"allow":["mcp(matomezu/join)"]},"trustedWorkspaces":["/w"]}` {
		t.Fatalf("Remove: %s", got)
	}
}

// 読めない設定と知らない形の設定は、誤りにして書き換えない
func TestAllowFileUnknownShape(t *testing.T) {
	for _, data := range []string{`{"userSettings":`, `null`, `[]`, `{} {}`, `{"userSettings":[]}`, `{"userSettings":{"globalPermissionGrants":"x"}}`, `{"userSettings":{"globalPermissionGrants":{"allow":{}}}}`} {
		f := SharedAllows(t.TempDir())
		writeAllows(t, f, data)
		if _, err := f.Missing(nil); err == nil {
			t.Errorf("%s: Missing read it", data)
		}
		if err := f.Add(Allows([]string{"view"})); err == nil {
			t.Errorf("%s: Add wrote it", data)
		}
		if _, err := f.Remove(); err == nil {
			t.Errorf("%s: Remove read it", data)
		}
		if got, _ := os.ReadFile(f.Path); string(got) != data {
			t.Errorf("%s: changed to %s", data, got)
		}
	}
}

// 設定がシンボリックリンクなら、リンクを残して先を書き換える
func TestAllowFileSymlink(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("symlinks need a privilege on Windows")
	}
	f := SharedAllows(t.TempDir())
	writeAllows(t, f, `{}`)
	real := filepath.Join(t.TempDir(), "real.json")
	if err := os.Rename(f.Path, real); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(real, f.Path); err != nil {
		t.Fatal(err)
	}
	if err := f.Add(Allows([]string{"view"})); err != nil {
		t.Fatal(err)
	}
	if st, err := os.Lstat(f.Path); err != nil || st.Mode()&os.ModeSymlink == 0 {
		t.Fatalf("the link is gone: %v %v", st, err)
	}
	if data, _ := os.ReadFile(real); !strings.Contains(string(data), "view") {
		t.Fatalf("the target: %s", data)
	}
}
