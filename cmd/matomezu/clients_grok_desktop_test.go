package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/alecthomas/kong"
	grokdesktop "github.com/umaxyon/matomezu/clients/grok/desktop"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 使わないならアプリの部品を外し、使うなら、名指したときだけ訊いて入れ直す
func TestAppChange(t *testing.T) {
	for name, c := range map[string]struct {
		app, had, enabled, named, yes   bool
		wantPut, wantRemoved, wantAsked bool
		wantFailed                      bool
		wantOut                         string
	}{
		"disable takes it out":           {app: true, had: true, named: true, wantRemoved: true, wantOut: "matomezu plugin enable grok"},
		"disable without the part":       {app: true, named: true},
		"enable asks and puts it back":   {app: true, enabled: true, named: true, yes: true, wantAsked: true, wantPut: true, wantOut: "what to allow"},
		"enable, answered no":            {app: true, enabled: true, named: true, wantAsked: true, wantFailed: true},
		"enable for every AI only tells": {app: true, enabled: true, yes: true, wantOut: "matomezu plugin enable grok"},
		"enable with the part there":     {app: true, had: true, enabled: true, named: true, yes: true},
		"no app":                         {enabled: true, named: true, yes: true},
	} {
		t.Run(name, func(t *testing.T) {
			put, removed, asked := false, false, false
			app := &aiApp{
				title: "the app", then: func(allow func(string) bool) string {
					if allow("write the permission?") {
						t.Error("enable wrote the permission")
					}
					return "what to allow"
				}, exists: func() bool { return c.app }, installed: func() bool { return c.had },
				install: func() error { put = true; return nil }, remove: func() (bool, error) { removed = c.had; return c.had, nil },
			}
			var out bytes.Buffer
			err := app.change(&out, c.enabled, c.named, "grok", func(string) bool { asked = true; return c.yes })
			if put != c.wantPut || removed != c.wantRemoved || asked != c.wantAsked || (err != nil) != c.wantFailed {
				t.Errorf("put %v, removed %v, asked %v, err %v", put, removed, asked, err)
			}
			if got := out.String(); (c.wantOut == "") != (got == "") || !strings.Contains(got, c.wantOut) {
				t.Errorf("out: %q", got)
			}
		})
	}
	if err := (*aiApp)(nil).change(io.Discard, true, true, "claude", nil); err != nil {
		t.Error(err)
	}
}

func TestAppTakeOutTellsItsFailure(t *testing.T) {
	broken := &aiApp{title: "the app", remove: func() (bool, error) { return false, errors.New("unreadable") }}
	if text, err := broken.takeOut(); text != "" || err == nil {
		t.Errorf("%q, %v", text, err)
	}
	if got := broken.afterRemove(nil); len(got) != 1 || !strings.Contains(got[0], "unreadable") {
		t.Errorf("after remove: %v", got)
	}
}

// 失敗の種類ごとの結果と、呼び出しを知らない daemon では、そのやり方の名乗りだけを下ろしてつなぎ直すこと
func TestDesktopRefresher(t *testing.T) {
	t.Setenv("MATOMEZU_HOME", t.TempDir())
	both := []grokdesktop.Refresh{grokdesktop.RefreshClear, grokdesktop.RefreshCompact}
	for _, c := range []struct {
		name    string
		err     error
		want    refreshResult
		refused bool
	}{
		{"done", nil, refreshDone, false},
		{"cut short", grokdesktop.ErrShortened, refreshShortened, false},
		{"failed", errors.New("no"), refreshFailed, false},
		{"another message is ahead", grokdesktop.ErrOthersMessage, refreshOvertaken, false},
		{"started without clearing", fmt.Errorf("%w: it ended", grokdesktop.ErrNotCleared), refreshFailed, true},
		{"unknown conversation", &grokdesktop.DaemonError{Status: 404, Code: "not_found"}, refreshFailed, false},
		{"unknown call", &grokdesktop.DaemonError{Status: 404}, refreshFailed, true},
	} {
		for i, mode := range []string{aiwire.RefreshClear, aiwire.RefreshCompact} {
			asked := ""
			other := func(context.Context, string, string) error {
				t.Errorf("%s, %s: asked the other way", c.name, mode)
				return nil
			}
			ask := map[grokdesktop.Refresh]desktopRefresh{both[0]: other, both[1]: other}
			ask[both[i]] = func(_ context.Context, _, text string) error {
				asked = text
				return c.err
			}
			r := newDesktopRefresher(func(context.Context) ([]grokdesktop.Refresh, error) { return both, nil }, ask)
			if got := r.modes(); !slices.Equal(got, []string{aiwire.RefreshClear, aiwire.RefreshCompact}) {
				t.Fatalf("%s: modes = %v", c.name, got)
			}
			if got := r.do(t.Context(), aiwire.WatchRefresh{Session: "C", Mode: mode, Text: "go on"}); got != c.want || asked != "go on" {
				t.Errorf("%s, %s: %s (asked with %q), want %s", c.name, mode, got, asked, c.want)
			}
			if slices.Contains(r.modes(), mode) == c.refused || len(r.modes()) == 0 || (len(r.relink) == 1) != c.refused {
				t.Errorf("%s, %s: modes = %v, relink = %d", c.name, mode, r.modes(), len(r.relink))
			}
		}
	}
	compactOnly := map[grokdesktop.Refresh]desktopRefresh{grokdesktop.RefreshCompact: func(context.Context, string, string) error { return nil }}
	if got := newDesktopRefresher(func(context.Context) ([]grokdesktop.Refresh, error) { return both, nil }, compactOnly).modes(); !slices.Equal(got, []string{aiwire.RefreshCompact}) {
		t.Errorf("modes with only one way to ask = %v", got)
	}
	none := func(context.Context) ([]grokdesktop.Refresh, error) { return nil, grokdesktop.ErrNoRefresh }
	if got := newDesktopRefresher(none, nil).modes(); got != nil {
		t.Errorf("modes without the daemon = %v", got)
	}
}

// 結果は、届くまで知らせ直し、届いたらやめる
func TestTellRunning(t *testing.T) {
	for _, c := range []struct{ arrives, want int }{{1, 1}, {3, 3}, {1000, tellRunningTries}} {
		told := 0
		tellRunning(func() bool { told++; return told >= c.arrives }, 0)
		if told != c.want {
			t.Errorf("arrives at %d: told %d times, want %d", c.arrives, told, c.want)
		}
	}
}

// 起こす回数の上限で、動かし直すよう書き添える。知らせの本文は書かない。
func TestDesktopDelivererEndsAfterItsMost(t *testing.T) {
	var out bytes.Buffer
	d := newDesktopDeliverer(&out)
	for i := range grokdesktop.WatchMost {
		if d.Enough() {
			t.Fatalf("enough after %d", i)
		}
		if got := d.deliver(aiwire.WakeOut{Text: "secret"}); got != aiwire.WakeWoken {
			t.Fatal(got)
		}
	}
	want := strings.Repeat(aiwire.WakeCallText+"\n", grokdesktop.WatchMost-1) + aiwire.WakeCallText + " " + watchEndsText + "\n"
	if !d.Enough() || out.String() != want {
		t.Errorf("%q", out.String())
	}
}

func TestInstallWithApp(t *testing.T) {
	missing := errors.New("grok was not found")
	for _, c := range []struct {
		name                string
		terminal, app, had  bool
		installedOnly, yes  bool
		wantPut, wantFailed bool
	}{
		{name: "nothing here", wantFailed: true},
		{name: "terminal only", terminal: true},
		{name: "app only, yes", app: true, yes: true, wantPut: true},
		{name: "app only, no", app: true, wantFailed: true},
		{name: "update does not add", terminal: true, app: true, installedOnly: true, yes: true},
		{name: "update refreshes", app: true, had: true, installedOnly: true, wantPut: true},
	} {
		t.Run(c.name, func(t *testing.T) {
			put, ran := false, false
			app := &aiApp{title: "the app", exists: func() bool { return c.app }, installed: func() bool { return c.had }, install: func() error { put = true; return nil }, then: func(func(string) bool) string { return "what to allow" }}
			var out bytes.Buffer
			var terminal func() error
			if c.terminal {
				terminal = func() error { ran = true; return nil }
			}
			err := installWithApp(app, terminal, missing, func() error {
				return app.put(&out, c.installedOnly, "install", func(string) bool { return c.yes }, nil)
			})
			if put != c.wantPut || ran != c.terminal || (err != nil) != c.wantFailed {
				t.Errorf("put %v, terminal %v, err %v", put, ran, err)
			}
			if told := strings.Contains(out.String(), "what to allow"); told != (c.wantPut && !c.installedOnly) {
				t.Errorf("told what to allow: %v", told)
			}
		})
	}
}

// アプリの部品の知らないフックの行は、アプリの形で、話しかけのフックにだけ直し方を渡し、終わりの値を 0 にする
func TestDesktopUnknownHookLine(t *testing.T) {
	parser, err := kong.New(&cli{}, cliOptions()...)
	if err != nil {
		t.Fatal(err)
	}
	_, call := partArgs(parser.Model, []string{"grok", "desktop", "hook", "x-future", "--y"})
	if !call.hook || !call.app || len(call.skipped) != 1 {
		t.Fatalf("%+v", call)
	}
	if m := call.mismatch("x"); m.Remove != "matomezu plugin remove grok" {
		t.Errorf("remove = %q", m.Remove)
	}
	for data, want := range map[string]string{
		`{"conversation_id":"C","hook_event_name":"beforeSubmitPrompt"}`: "additional_context",
		`{"conversation_id":"C","hook_event_name":"preToolUse"}`:         "",
	} {
		var out bytes.Buffer
		answerGrokPartFailed(&out, []byte(data), "how to fix")
		if got := out.String(); (want == "") != (got == "") || !strings.Contains(got, want) {
			t.Errorf("%s: %s", data, got)
		}
	}
}

// アプリの会話の AI には、アプリの端末で動かす watch のコマンドを伝える
func TestDesktopWatchText(t *testing.T) {
	if got := desktopWatchText(); !strings.Contains(got, grokdesktop.WatchCommand) {
		t.Fatal(got)
	}
}

// アプリに頼んで起こすプロセスがいるかは、保管庫フォルダの書き留めで分かる
func TestDesktopAppWakes(t *testing.T) {
	t.Setenv("MATOMEZU_HOME", t.TempDir())
	note, err := desktopWakeNote()
	if err != nil {
		t.Fatal(err)
	}
	if err := note.Open(strconv.Itoa(os.Getpid())); err != nil {
		t.Fatal(err)
	}
	if _, wakes := desktopAppWakes(); !wakes {
		t.Error("the process that waits is not seen")
	}
}

// 開かれていない会話の知らせは、預けたと常駐に答える
func TestDesktopWakesHold(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the daemon listens on a named pipe there")
	}
	user, err := os.MkdirTemp("", "m") // t.TempDir は、Mac のソケットのパスの上限を超える
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(user) })
	root := filepath.Join(user, ".grok", "agent-host-daemon")
	if err := os.MkdirAll(root, 0o700); err != nil {
		t.Fatal(err)
	}
	listener, err := net.Listen("unix", filepath.Join(root, "daemon.sock"))
	if err != nil {
		t.Fatal(err)
	}
	var protocols http.Protocols
	protocols.SetUnencryptedHTTP2(true)
	app := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"sessions":[{"sessionId":"C"}]}`)
	}))
	_ = app.Listener.Close()
	app.Listener, app.Config.Protocols = listener, &protocols
	app.Start()
	defer app.Close()
	d := desktopWakes{&grokdesktop.Wakes{Failing: func(why error) { t.Error(why) }, Daemon: grokdesktop.UserDaemon(user)}}
	if got := d.deliver(aiwire.WakeOut{Session: "C"}); got != aiwire.WakeHeld {
		t.Errorf("a conversation that is not open: %q", got)
	}
}
