package program

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const paneAddress = "http://127.0.0.1:54109/"
const siteRule = "[browser_use.origins.\"http://127.0.0.1:54109\"]\naccess = \"deny\"\n"

func browserSettings(t *testing.T, data string) *BrowserPolicy {
	t.Helper()
	p, err := NewBrowserPolicy(t.TempDir(), paneAddress)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p.path, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestBrowserPolicyAppend(t *testing.T) {
	t.Parallel()
	before := "# keep\r\nmodel = 'example'\r\n[browser_use.origins.'https://example.test']\r\naccess = 'allow'"
	p := browserSettings(t, before)
	add, apply, err := p.Plan()
	if err != nil || apply == nil || add != strings.ReplaceAll("\n"+siteRule, "\n", "\r\n") {
		t.Fatalf("plan %q %v", add, err)
	}
	read := func(path string) string {
		t.Helper()
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	if read(p.path) != before || p.Denied() {
		t.Fatal("changed before confirmation")
	}
	if err := apply(); err != nil {
		t.Fatal(err)
	}
	if !p.Denied() || read(p.path) != before+add {
		t.Fatal("wrong settings")
	}
	if apply() == nil {
		t.Fatal("replayed approval")
	}
	if add, apply, err := p.Plan(); err != nil || add != "" || apply != nil {
		t.Fatal("duplicate addition")
	}
	backups, err := filepath.Glob(p.path + ".matomezu-*.bak")
	if err != nil || len(backups) != 1 || read(backups[0]) != before {
		t.Fatal("backup")
	}
	if err := os.Remove(p.path); err != nil {
		t.Fatal(err)
	}
	if p.Denied() {
		t.Fatal("missing settings accepted")
	}
}

func TestBrowserPolicyRefusesConflicts(t *testing.T) {
	t.Parallel()
	for _, data := range []string{"[", strings.Replace(siteRule, "deny", "allow", 1), strings.Replace(siteRule, "access", "uploads", 1), "browser_use = 1", "browser_use.origins = {}"} {
		p := browserSettings(t, data)
		if p.Denied() {
			t.Fatal("accepted", data)
		}
		if _, apply, err := p.Plan(); err == nil || apply != nil {
			t.Fatal("would change", data)
		}
	}
	for _, data := range []string{strings.Replace(siteRule, "54109", "54110", 1), strings.ToUpper(siteRule), "# no rule\n", "note = '''" + siteRule + "'''"} {
		if browserSettings(t, data).Denied() {
			t.Fatal("unrelated rule", data)
		}
	}
}
func TestBrowserPolicyChangedDuringConfirmation(t *testing.T) {
	t.Parallel()
	p := browserSettings(t, "")
	_, apply, err := p.Plan()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p.path, []byte("# edited"), 0600); err != nil {
		t.Fatal(err)
	}
	if apply() == nil {
		t.Fatal("overwrote edit")
	}
	if err := os.Remove(p.path); err != nil {
		t.Fatal(err)
	}
	_, apply, err = p.Plan()
	if err != nil || apply == nil {
		t.Fatal("missing file", err)
	}
	if err := apply(); err != nil || !p.Denied() {
		t.Fatal("not created", err)
	}
}

func TestBrowserPolicyAddress(t *testing.T) {
	t.Parallel()
	for _, address := range []string{"http://example.org:54109/", "http://127.0.0.1:54109/path", "http://127.0.0.1:54109/?x", "http://127.0.0.1:0/"} {
		if _, err := NewBrowserPolicy(t.TempDir(), address); err == nil {
			t.Fatal(address)
		}
	}
}
