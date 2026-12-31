package program

import (
	"os"
	"path/filepath"
	"testing"
)

func TestOpenedConversation(t *testing.T) {
	const (
		a = "/h/sessions/2026/12/22/rollout-2026-12-22T13-48-41-01a29c14-a0b2-7aa3-814f-4702574982ec.jsonl"
		b = "/h/sessions/2026/12/22/rollout-2026-12-22T13-52-41-01a29c17-28de-7a61-9264-126ef06da4bd.jsonl"
	)
	for _, c := range []struct {
		files []string
		want  string
	}{
		{nil, ""},
		{[]string{"/dev/null", "/h/history.jsonl", "socket:[1]"}, ""},
		{[]string{"/dev/null", a}, "01a29c14-a0b2-7aa3-814f-4702574982ec"},
		{[]string{a, a}, "01a29c14-a0b2-7aa3-814f-4702574982ec"},
		{[]string{a, b}, ""},
		{[]string{a, b, a}, ""},
	} {
		if got := OpenedConversation(c.files); got != c.want {
			t.Errorf("%v: %q, want %q", c.files, got, c.want)
		}
	}
}

func TestDaemonPID(t *testing.T) {
	home := t.TempDir()
	if got := DaemonPID(home); got != "" {
		t.Fatalf("no file: %q", got)
	}
	dir := filepath.Join(home, "app-server-daemon")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	for text, want := range map[string]string{`{"pid":67121,"processStartTime":"x"}`: "67121", `{}`: "", `broken`: ""} {
		if err := os.WriteFile(filepath.Join(dir, "daemon.pid"), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
		if got := DaemonPID(home); got != want {
			t.Errorf("%s: %q, want %q", text, got, want)
		}
	}
}

// 共有の app-server とは別の Codex だと言うのは、会話を持つプロセスが分かり、共有の app-server の物でないときだけ
func TestOwnServer(t *testing.T) {
	home := t.TempDir()
	if err := os.MkdirAll(filepath.Join(home, "app-server-daemon"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, "app-server-daemon", "daemon.pid"), []byte(`{"pid":7}`), 0o600); err != nil {
		t.Fatal(err)
	}
	for host, want := range map[string]bool{"": false, "7": false, "8": true} {
		if got := OwnServer(home, host); got != want {
			t.Errorf("OwnServer(%q) = %v", host, got)
		}
	}
	if !OwnServer(t.TempDir(), "7") {
		t.Error("no shared daemon: want true")
	}
}

// ほかのアプリに会話を出す app-server だけに当たり、端末の Codex には当たらない
func TestServesApp(t *testing.T) {
	for _, c := range []struct {
		args []string
		want bool
	}{
		{nil, false},
		{[]string{"codex"}, false},
		{[]string{"codex", "--no-daemon", "resume"}, false},
		{[]string{"/opt/app-server/codex", "resume"}, false},
		{[]string{"codex", "app-server", "--listen", "unix://", "--managed-daemon"}, false},
		{[]string{"codex", "app-server"}, true},
		{[]string{"codex", "-c", "features.x=true", "app-server", "--analytics-default-enabled"}, true},
	} {
		if got := ServesApp(c.args); got != c.want {
			t.Errorf("%q: %v", c.args, got)
		}
	}
}

func TestAppConversations(t *testing.T) {
	const a = "01a29c14-a0b2-7aa3-814f-4702574982ec"
	const b = "01a29c17-28de-7a61-9264-126ef06da4bd"
	home := t.TempDir()
	locks := filepath.Join(home, "thread-writer-locks")
	files := []string{
		filepath.Join(home, a+".lock"),
		filepath.Join(locks, "bad.lock"),
		filepath.Join(locks, b+".lock.tmp"),
		filepath.Join(locks, b),
		filepath.Join(home, "sessions", "rollout-time-"+a+".jsonl"),
	}
	if got := AppConversations(files); len(got) != 0 {
		t.Fatalf("unrelated files: %v", got)
	}
	first := filepath.Join(locks, a+".lock")
	files = append(files, first, filepath.Join(locks, b+".lock"), first)
	if got := AppConversations(files); len(got) != 2 || got[0] != a || got[1] != b {
		t.Fatalf("two conversations: %v", got)
	}
}
