package main

import (
	"testing"

	"github.com/alecthomas/kong"
)

// AI の表の名前は、部品の組（matomezu <AI の名前>）と同じ。別名も引ける。知らない名前は断る（黙って Claude Code にしない）
func TestAIClientsMatchThePartGroups(t *testing.T) {
	t.Parallel()
	parser, err := kong.New(&cli{}, cliOptions()...)
	if err != nil {
		t.Fatal(err)
	}
	parts := map[string]bool{}
	for _, c := range parser.Model.Node.Children {
		if c.Tag.Has("part") {
			parts[c.Name] = true
		}
	}
	for _, c := range aiClients {
		if !parts[c.name] {
			t.Errorf("%s is not a part group of the CLI", c.name)
		}
		delete(parts, c.name)
		if len(c.remove) == 0 || len(c.remove[0]) == 0 {
			t.Errorf("%s has no command to remove its plugin", c.name)
		}
	}
	if len(parts) > 0 {
		t.Errorf("part groups missing from aiClients: %v", parts)
	}
	if c, ok := aiClientNamed("claude"); !ok || c.name != "claude-code" {
		t.Errorf("claude: %+v %v", c, ok)
	}
	if c, ok := aiClientNamed("agy"); !ok || c.name != "antigravity" {
		t.Errorf("agy: %+v %v", c, ok)
	}
	if _, err := aiPluginFor("gemini"); err == nil {
		t.Error("an unknown AI program was accepted")
	}
	if _, err := aiPluginFor("opencode"); err == nil {
		t.Error("opencode has no bundled plugin")
	}
	if got := aiClientNames(withPlugin); got != "claude-code, codex, antigravity, grok or muse" {
		t.Errorf("names: %q", got)
	}
}

// どの AI も、外すコマンドの最初の語が AI のプログラムのコマンド（command はそこから引く）
func TestAIClientsNameTheirCommand(t *testing.T) {
	for _, c := range aiClients {
		if len(c.remove) == 0 || len(c.remove[0]) == 0 || c.command() == "" {
			t.Fatalf("%s has no command in remove", c.name)
		}
		if got, ok := aiClientOfProgram(c.command()); !ok || got.name != c.name {
			t.Fatalf("aiClientOfProgram(%q) = %s, want %s", c.command(), got.name, c.name)
		}
	}
}

// 閉じるか起動し直すプログラムの文は、AI の表の全部と、コマンドを持つデスクトップアプリを並べる
func TestAIAppTitles(t *testing.T) {
	t.Parallel()
	if got := aiAppTitles(); got != "Claude Code, Claude Desktop, Codex, the Codex app, opencode, the opencode app, Antigravity, Grok Build and Muse Code" {
		t.Errorf("titles: %q", got)
	}
}
