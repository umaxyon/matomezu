package desktop

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func hooksWith(t *testing.T, text string) HooksFile {
	t.Helper()
	f := UserHooks(t.TempDir())
	if text != "" {
		if err := os.MkdirAll(filepath.Dir(f.Path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(f.Path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return f
}

func textOf(t *testing.T, f HooksFile) string {
	t.Helper()
	b, err := os.ReadFile(f.Path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestHooksFileKeepsOtherLines(t *testing.T) {
	f := hooksWith(t, `{"version":1,"other":12345678901234567890,"hooks":{"stop":[{"command":"mine.sh","timeout":5},{"command":"matomezu grok desktop hook old"}],"afterFileEdit":[]}}`)
	if changed, err := f.Add(); err != nil || !changed {
		t.Fatalf("Add = %v, %v", changed, err)
	}
	got := textOf(t, f)
	for _, want := range []string{"mine.sh", "12345678901234567890", "afterFileEdit", hookCommand + "stop", hookCommand + "pre-tool"} {
		if !strings.Contains(got, want) {
			t.Errorf("%q is missing: %s", want, got)
		}
	}
	if strings.Contains(got, hookCommand+"old") {
		t.Errorf("the old line stays: %s", got)
	}
	if changed, err := f.Add(); err != nil || changed {
		t.Errorf("second Add = %v, %v", changed, err)
	}
	if !f.Installed() {
		t.Error("Installed is false after Add")
	}
	if changed, err := f.Remove(); err != nil || !changed {
		t.Fatalf("Remove = %v, %v", changed, err)
	}
	got = textOf(t, f)
	if strings.Contains(got, hookCommand) || !strings.Contains(got, "mine.sh") || !strings.Contains(got, "afterFileEdit") || f.Installed() {
		t.Errorf("after Remove: %s", got)
	}
}

func TestHooksFileMissing(t *testing.T) {
	f := hooksWith(t, "")
	if changed, err := f.Remove(); err != nil || changed {
		t.Errorf("Remove = %v, %v", changed, err)
	}
	if _, err := os.Stat(f.Path); err == nil {
		t.Error("Remove made the file")
	}
	if changed, err := f.Add(); err != nil || !changed || !f.Installed() {
		t.Errorf("Add = %v, %v", changed, err)
	}
}

func TestHooksFileUnreadableStays(t *testing.T) {
	for _, text := range []string{`{"hooks":`, `null`, `[]`, `{} {}`, `{"hooks":[]}`, `{"hooks":{"stop":{}}}`} {
		f := hooksWith(t, text)
		if _, err := f.Add(); err == nil {
			t.Errorf("Add accepted %s", text)
		}
		if _, err := f.Remove(); err == nil {
			t.Errorf("Remove accepted %s", text)
		}
		if got := textOf(t, f); got != text {
			t.Errorf("%s became %s", text, got)
		}
	}
}
