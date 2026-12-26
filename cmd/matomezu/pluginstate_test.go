package main

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/plugin"
	"github.com/umaxyon/matomezu/internal/ptyrun"
	"github.com/umaxyon/matomezu/internal/server"
)

// matomezu list-plugins の行: 列をそろえ、様子は短い英語で。外した物の版は -
func TestWritePluginStates(t *testing.T) {
	t.Parallel()
	var plugins []pluginState
	if err := json.Unmarshal([]byte(`[
		{"id":"@you/hello","version":"1.2.0","state":"on"},
		{"id":"@you/tetris","version":"0.3.0","state":"off"},
		{"id":"@you/chess","version":"0.1.0","state":"unmet","unmet":[{"kind":"missing","dependency":"@you/board"},{"kind":"version","dependency":"@you/rules","range":"^2.0.0","version":"1.0.0"}]},
		{"id":"@you/game","version":"0.2.0","state":"failed","reason":"E331"},
		{"id":"@you/ui","version":"1.0.0","state":"on","warned":true},
		{"id":"@you/old","state":"dropped"}
	]`), &plugins); err != nil {
		t.Fatal(err)
	}
	var b strings.Builder
	writePluginStates(&b, plugins)
	want := `@you/hello   1.2.0  on
@you/tetris  0.3.0  off
@you/chess   0.1.0  off: needs @you/board, @you/rules ^2.0.0 (it has 1.0.0)
@you/game    0.2.0  off: could not be built (E331)
@you/ui      1.0.0  on, but some of its definitions do not work
@you/old     -      not read: uninstall it
`
	if b.String() != want {
		t.Fatalf("got\n%s\nwant\n%s", b.String(), want)
	}
	b.Reset()
	writePluginStates(&b, nil)
	if b.String() != "No plugins are installed.\n" {
		t.Fatalf("none = %q", b.String())
	}
}

// 常駐の PluginState を JSON にして読み戻しても、list-plugins の写しの中身は変わらない
func TestPluginStateReadsServerPluginState(t *testing.T) {
	t.Parallel()
	src := server.PluginState{
		ID:      "@you/chess",
		Version: "0.1.0",
		State:   "unmet",
		Warned:  true,
		Unmet:   []plugin.Unmet{{Kind: plugin.UnmetVersion, Dependency: "@you/rules", Range: "^2.0.0", Version: "1.0.0"}},
		Reason:  "E331",
	}
	b, err := json.Marshal(src)
	if err != nil {
		t.Fatal(err)
	}
	var got pluginState
	if err := json.Unmarshal(b, &got); err != nil {
		t.Fatal(err)
	}
	if got.ID != src.ID || got.Version != src.Version || got.State != src.State || got.Warned != src.Warned || got.Reason != src.Reason {
		t.Fatalf("got %+v", got)
	}
	if len(got.Unmet) != 1 || got.Unmet[0] != src.Unmet[0] {
		t.Fatalf("unmet = %+v", got.Unmet)
	}
}

// clients/agentio の出来事の名前は、internal/ptyrun の Event の値と同じ
func TestRunEventNamesMatchPtyrun(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		got  string
		want ptyrun.Event
	}{
		{agentio.RunEventSession, ptyrun.EventSession},
		{agentio.RunEventTurn, ptyrun.EventTurn},
		{agentio.RunEventTool, ptyrun.EventTool},
		{agentio.RunEventAsk, ptyrun.EventAsk},
		{agentio.RunEventIdle, ptyrun.EventIdle},
		{agentio.RunEventOther, ptyrun.EventOther},
		{agentio.RunEventCompacted, ptyrun.EventCompacted},
	} {
		if c.got != string(c.want) {
			t.Errorf("%q, want %q", c.got, c.want)
		}
	}
}

// 利用者だけが打てる: 端末でなければ常駐に頼まずに断り、訊かれていいえなら頼まない
func TestPluginCommandsAreTheUsers(t *testing.T) {
	t.Parallel()
	noServer := func() (*home.Server, error) {
		t.Helper()
		t.Fatal("asked the server")
		return nil, nil
	}
	runs := map[string]func(terminalIO) error{
		"list-plugins":     func(io terminalIO) error { return (&listPluginsCmd{}).run(io, noServer) },
		"disable-plugin":   func(io terminalIO) error { return (&disablePluginCmd{ID: "@you/hello"}).run(io, noServer) },
		"uninstall-plugin": func(io terminalIO) error { return (&uninstallPluginCmd{ID: "@you/hello"}).run(io, noServer) },
		"reset-ui-mapping": func(io terminalIO) error { return (&resetUiMappingCmd{}).run(io, noServer) },
	}
	for name, run := range runs {
		var out strings.Builder
		if err := run(terminalIO{on: func() bool { return false }, in: strings.NewReader(""), out: &out}); !errors.Is(err, errNotTerminal) {
			t.Fatalf("%s from an AI = %v", name, err)
		}
		if name == "list-plugins" {
			continue
		}
		no, asked := "n\n", "[Y/n] "
		if name == "uninstall-plugin" { // 戻せないので、Enter だけでも行わない
			no, asked = "\n", "[y/N] "
		}
		out.Reset()
		if err := run(terminalIO{on: func() bool { return true }, in: strings.NewReader(no), out: &out}); err != nil || !strings.HasSuffix(out.String(), asked+"Nothing was changed.\n") {
			t.Fatalf("%s answered no = %v %q", name, err, out.String())
		}
	}
}

// 確認の要る AI のプログラムには、初めて入れるときだけ訊き、はいのときだけ入れる
func TestPluginAsksBeforeTheFirstInstall(t *testing.T) {
	for _, c := range []struct {
		name, ask, installed string
		answer               bool
		asked, refused       bool
	}{
		{"first, yes", "ok?", "", true, true, false},
		{"first, no", "ok?", "", false, true, true},
		{"an update", "ok?", "1.0.0", false, false, false},
		{"nothing to ask", "", "", false, false, false},
	} {
		asked := false
		err := aiPlugin{name: "a", program: "a", askFirst: c.ask}.mayInstall(c.installed, func(string) bool { asked = true; return c.answer })
		if asked != c.asked || (err != nil) != c.refused {
			t.Errorf("%s: asked %v, %v", c.name, asked, err)
		}
	}
}
