package program

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gofrs/flock"
)

const otherRule = `{"effect":"allow","durability":"local_persistent","rule":{"kind":"tool_action","tool_name":"mcp__other__send_message"},"reason":null}`

func policyWith(rule string) string { return `{"schema_version":2,"rules":[` + rule + `]}` }

func putPolicy(t *testing.T, path, text string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(text), 0600); err != nil {
		t.Fatal(err)
	}
}

func checkPolicy(t *testing.T, path, text string) {
	t.Helper()
	got, err := os.ReadFile(path)
	if err != nil || string(got) != text {
		t.Fatalf("policy changed: %s %v", got, err)
	}
}

func TestSendGrantInstallAndRemove(t *testing.T) {
	path := filepath.Join(t.TempDir(), "muse", "approval-policy.json")
	if msg, err := AllowSend(path, func(q string) bool {
		if !strings.Contains(q, path) || !strings.HasSuffix(q, "[y/N] ") {
			t.Fatal(q)
		}
		return false
	}); err != nil || msg != AllowManually {
		t.Fatal(msg, err)
	}
	if _, err := os.Stat(filepath.Dir(path)); !os.IsNotExist(err) {
		t.Fatal("decline should not create the settings folder")
	}
	for i := 0; i < 2; i++ {
		asked := 0
		for range 2 {
			if _, err := AllowSend(path, func(string) bool { asked++; return true }); err != nil {
				t.Fatal(err)
			}
		}
		_, rules, err := readPolicy(path)
		if err != nil || asked != 1 || len(rules) != 1 || !ownGrant(rules[0]) {
			t.Fatal(asked, rules, err)
		}
		if ok, err := RemoveSend(path); err != nil || !ok {
			t.Fatal(ok, err)
		}
		if ok, err := RemoveSend(path); err != nil || ok {
			t.Fatal(ok, err)
		}
	}
}

func TestSendGrantKeepExisting(t *testing.T) {
	path := filepath.Join(t.TempDir(), "approval-policy.json")
	user := strings.Replace(otherRule, "mcp__other__send_message", sendTool, 1)
	deny := strings.Replace(user, "allow", "deny", 1)
	for _, text := range []string{policyWith(user), policyWith(deny), policyWith(user + "," + deny), policyWith(strings.Replace(user, "null", `"mine"`, 1)), policyWith(`{"rule":{"kind":"unknown"}}`), policyWith("null"), `{"schema_version":3,"rules":[]}`, `{"schema_version":2,"rules":[],"rules":[]}`, "{", "null", ""} {
		putPolicy(t, path, text)
		AllowSend(path, func(string) bool { t.Fatal(text); return true })
		if changed, _ := RemoveSend(path); changed {
			t.Fatal(text)
		}
		checkPolicy(t, path, text)
	}
	putPolicy(t, path, policyWith(""))
	note, err := AllowSend(path, func(string) bool { putPolicy(t, path, policyWith(deny)); return true })
	if note != reviewPolicy {
		t.Fatal(note)
	}
	if err != nil {
		t.Fatal(err)
	}
	checkPolicy(t, path, policyWith(deny))
	putPolicy(t, path, policyWith(""))
	note, err = AllowSend(path, func(string) bool { putPolicy(t, path, policyWith(user)); return true })
	if err != nil || note != "" {
		t.Fatal(note, err)
	}
	checkPolicy(t, path, policyWith(user))
}

func TestSendGrantKeepParallelChange(t *testing.T) {
	path := filepath.Join(t.TempDir(), "approval-policy.json")
	if _, err := AllowSend(path, func(string) bool { putPolicy(t, path, policyWith(otherRule)); return true }); err != nil {
		t.Fatal(err)
	}
	_, rules, err := readPolicy(path)
	if err != nil || len(rules) != 2 || !ownGrant(rules[1]) {
		t.Fatal(rules, err)
	}
	if changed, err := RemoveSend(path); err != nil || !changed {
		t.Fatal(changed, err)
	}
	_, rules, err = readPolicy(path)
	if err != nil || len(rules) != 1 || rules[0].(map[string]any)["rule"].(map[string]any)["tool_name"] != "mcp__other__send_message" {
		t.Fatal(rules, err)
	}
}

func TestSendGrantBusyAndSymlink(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "approval-policy.json")
	putPolicy(t, path, policyWith(""))
	lock := flock.New(filepath.Join(dir, "approval-policy.lock"))
	if err := lock.Lock(); err != nil {
		t.Fatal(err)
	}
	defer lock.Unlock()
	if _, err := AllowSend(path, func(string) bool { return true }); err == nil {
		t.Fatal("ignored lock")
	}
	checkPolicy(t, path, policyWith(""))
	link := filepath.Join(dir, "linked")
	if err := os.Symlink(path, link); err != nil {
		t.Skip(err)
	}
	if _, err := AllowSend(link, func(string) bool { t.Fatal("followed link"); return true }); err == nil {
		t.Fatal("accepted link")
	}
}

func TestApprovalPath(t *testing.T) {
	xdg, home, profile := t.TempDir(), t.TempDir(), t.TempDir()
	under := func(dir ...string) string {
		return filepath.Join(append(dir, "muse", "approval-policy.json")...)
	}
	all := map[string]string{"XDG_CONFIG_HOME": xdg, "HOME": home, "USERPROFILE": profile}
	for _, tc := range []struct {
		goos, goarch string
		env          map[string]string
		want         string
	}{
		{"linux", "amd64", all, under(xdg)},
		{"darwin", "arm64", all, under(xdg)},
		{"windows", "amd64", all, under(xdg)},
		{"linux", "amd64", map[string]string{"HOME": home}, under(home, ".config")},
		{"darwin", "arm64", map[string]string{"HOME": home}, under(home, ".config")},
		{"windows", "amd64", map[string]string{"HOME": home, "USERPROFILE": profile}, under(home, ".config")},
		{"windows", "amd64", map[string]string{"USERPROFILE": profile}, under(profile, ".config")},
		{"linux", "amd64", map[string]string{"USERPROFILE": profile}, ""},
		{"linux", "amd64", map[string]string{"XDG_CONFIG_HOME": "relative", "HOME": home}, ""},
		{"linux", "arm64", all, ""},
		{"darwin", "amd64", all, ""},
		{"windows", "arm64", all, ""},
	} {
		if got := approvalPath(tc.goos, tc.goarch, func(k string) string { return tc.env[k] }); got != tc.want {
			t.Errorf("%s/%s %v: %q, want %q", tc.goos, tc.goarch, tc.env, got, tc.want)
		}
	}
}

func TestMuseApprovalVersionAndServer(t *testing.T) {
	const inspect = `{"valid":true,"plugin":{"id":"matomezu","capabilities":{"mcp_servers":[{"id":"matomezu","transport":"stdio","command":["matomezu","muse","mcp"]}]}}}`
	if !CanAllow([]byte(approvalVersion+"\n"), []byte(inspect)) || CanAllow([]byte("1.5.6"), []byte(inspect)) || CanAllow([]byte(approvalVersion), []byte(strings.Replace(inspect, "muse", "something", 1))) {
		t.Fatal("unexpected approval eligibility")
	}
}
