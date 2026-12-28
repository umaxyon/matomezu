package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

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
				title: "the app", then: "what to allow", exists: func() bool { return c.app }, installed: func() bool { return c.had },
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
	if got := broken.afterRemove(); len(got) != 1 || !strings.Contains(got[0], "unreadable") {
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
			other := func(context.Context, string) error { t.Errorf("%s, %s: asked the other way", c.name, mode); return nil }
			ask := map[grokdesktop.Refresh]desktopRefresh{both[0]: other, both[1]: other}
			ask[both[i]] = func(_ context.Context, text string) error {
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
	compactOnly := map[grokdesktop.Refresh]desktopRefresh{grokdesktop.RefreshCompact: func(context.Context, string) error { return nil }}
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

func TestWakingDelivererEndsAfterItsMost(t *testing.T) {
	var out bytes.Buffer
	d := &wakingDeliverer{out: &out, most: 2}
	for i := range 2 {
		if d.enough() {
			t.Fatalf("enough after %d", i)
		}
		if got := d.deliver(aiwire.WakeOut{Text: "secret"}); got != aiwire.WakeWoken {
			t.Fatal(got)
		}
	}
	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if !d.enough() || len(lines) != 2 || lines[0] != aiwire.WakeCallText || !strings.Contains(lines[1], "start it again") || strings.Contains(out.String(), "secret") {
		t.Errorf("%q", lines)
	}
}

// 初回の接続が遅れたら一度だけ案内し、つながった後は通常どおりに起こす。
func TestDesktopWatchWaiting(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var out bytes.Buffer
		d := &wakingDeliverer{out: &out, most: 2}
		d.waitForConnection()
		time.Sleep(30*time.Second - time.Nanosecond)
		synctest.Wait()
		d.mu.Lock()
		early := out.String()
		d.mu.Unlock()
		if early != "" {
			t.Fatal(early)
		}
		time.Sleep(time.Nanosecond)
		synctest.Wait()
		line := out.String()
		if !strings.HasPrefix(line, "matomezu:") || strings.Count(line, "\n") != 1 || !strings.Contains(line, grokdesktop.WatchCommand) || !strings.Contains(line, "Command Allowlist") || d.enough() {
			t.Fatal(line)
		}
		time.Sleep(2 * time.Minute)
		synctest.Wait()
		if out.String() != line {
			t.Fatal(out.String())
		}
		d.connected(context.Background(), nil)
		if d.deliver(aiwire.WakeOut{}) != aiwire.WakeWoken || !d.enough() || out.String() != line+aiwire.WakeCallText+" "+watchEndsText+"\n" {
			t.Fatal(out.String())
		}
	})
}

// 接続が済んだとき、先に知らせを受けたとき、途中で終了したときは案内しない。
func TestDesktopWatchStopsWaiting(t *testing.T) {
	for _, event := range []string{"connected", "notice", "closed"} {
		t.Run(event, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				var out bytes.Buffer
				d := &wakingDeliverer{out: &out, most: 2}
				d.waitForConnection()
				time.Sleep(time.Second)
				want := ""
				switch event {
				case "connected":
					d.connected(context.Background(), nil)
				case "notice":
					d.deliver(aiwire.WakeOut{})
					want = aiwire.WakeCallText + "\n"
				case "closed":
					d.close()
				}
				time.Sleep(time.Minute)
				synctest.Wait()
				if out.String() != want {
					t.Fatalf("got %q, want %q", out.String(), want)
				}
			})
		})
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
			app := &aiApp{title: "the app", exists: func() bool { return c.app }, installed: func() bool { return c.had }, install: func() error { put = true; return nil }, then: "what to allow"}
			var out bytes.Buffer
			var terminal func() error
			if c.terminal {
				terminal = func() error { ran = true; return nil }
			}
			err := installWithApp(app, terminal, missing, func() error {
				return app.put(&out, c.installedOnly, "install", func(string) bool { return c.yes })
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
