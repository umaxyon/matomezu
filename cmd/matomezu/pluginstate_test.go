package main

import (
	"encoding/json"
	"strings"
	"testing"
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
