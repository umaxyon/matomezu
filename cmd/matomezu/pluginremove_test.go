package main

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	opencodeprogram "github.com/umaxyon/matomezu/clients/opencode/program"
)

func TestPluginRemove(t *testing.T) {
	t.Setenv("XDG_CONFIG_HOME", t.TempDir()) // このマシンの opencode の設定を見ない
	cases := []struct {
		name    string
		ai      []string
		missing string // PATH に無いプログラム
		fails   string // 失敗するコマンド（空白でつないだ物）
		ran     []string
		out     string // 出力に含む物
		wantErr bool
		files   string // コマンドが無いときに、ファイルで置いたプラグイン: placed は消せる、stuck は消せない
	}{
		{name: "all in order", out: "antigravity: cleaned up", ran: []string{
			"claude plugin uninstall matomezu@matomezu", "claude plugin marketplace remove matomezu",
			"codex plugin remove matomezu@matomezu", "codex plugin marketplace remove matomezu",
			"opencode plugin remove matomezu-opencode",
			"agy plugin uninstall matomezu",
			"grok plugin uninstall matomezu",
			"muse plugins remove matomezu",
		}},
		{name: "only the named", ai: []string{"codex"}, ran: []string{
			"codex plugin remove matomezu@matomezu", "codex plugin marketplace remove matomezu",
		}},
		{name: "skips a program not on PATH", missing: "claude", out: "claude-code: skipped (claude was not found)", ran: []string{
			"codex plugin remove matomezu@matomezu", "codex plugin marketplace remove matomezu",
			"opencode plugin remove matomezu-opencode",
			"agy plugin uninstall matomezu",
			"grok plugin uninstall matomezu",
			"muse plugins remove matomezu",
		}},
		{name: "goes on after a failure", ai: []string{"claude-code", "opencode"}, fails: "claude plugin uninstall matomezu@matomezu", wantErr: true, ran: []string{
			"claude plugin uninstall matomezu@matomezu", "claude plugin marketplace remove matomezu",
			"opencode plugin remove matomezu-opencode",
		}},
		{name: "cleans up the settings of a program not on PATH", ai: []string{"agy"}, missing: "agy", out: "antigravity: cleaned up"},
		{name: "removes the files of a program not on PATH", ai: []string{"agy"}, missing: "agy", files: "placed", out: "antigravity: the matomezu plugin is removed\nantigravity: cleaned up"},
		{name: "fails when the files stay", ai: []string{"agy"}, missing: "agy", files: "stuck", out: "antigravity: cleaned up", wantErr: true},
		{name: "unknown name", ai: []string{"gemini"}, wantErr: true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			var out bytes.Buffer
			missing := c.missing
			var ran []string
			r := remover{
				out: &out,
				findProgram: func(p string) (string, error) {
					if p == c.missing {
						return "", errors.New("not found")
					}
					return p, nil
				},
				run: func(name string, args ...string) error {
					line := strings.Join(append([]string{name}, args...), " ")
					ran = append(ran, line)
					if line == c.fails {
						return errors.New("exit status 1")
					}
					return nil
				},
				removeFiles: func(aiClient) (bool, error) {
					if c.files == "stuck" {
						return true, errors.New("in use")
					}
					return c.files == "placed", nil
				},
				afterRemove: func(c aiClient) []string {
					if c.name != "antigravity" {
						return nil
					}
					if c.command() != missing && (len(ran) == 0 || ran[len(ran)-1] != "agy plugin uninstall matomezu") {
						t.Errorf("cleaned up before the plugin was removed: %q", ran)
					}
					return []string{"cleaned up"}
				},
			}
			err := r.remove(c.ai)
			if (err != nil) != c.wantErr {
				t.Errorf("err %v, want error %v", err, c.wantErr)
			}
			if !slices.Equal(ran, c.ran) {
				t.Errorf("ran %q, want %q", ran, c.ran)
			}
			if !strings.Contains(out.String(), c.out) {
				t.Errorf("output %q does not contain %q", out.String(), c.out)
			}
		})
	}
}

// matomezu update のあとの opencode の行（版付き）も外す。opencode は、設定の行と違う書き方で名指すと、何もせずに成功で終わる。外れずに残れば（opencode が見つからないときも）、残ったファイルを挙げて失敗にする
func TestPluginRemoveTakesOffTheUpdatedOpencodePart(t *testing.T) {
	for _, c := range []struct{ stays, missing bool }{{}, {stays: true}, {stays: true, missing: true}} {
		stays := c.stays
		config := t.TempDir()
		t.Setenv("XDG_CONFIG_HOME", config)
		file := filepath.Join(config, "opencode", "opencode.json")
		if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
			t.Fatal(err)
		}
		row := opencodeprogram.Add("1.2.0")[3]
		if err := os.WriteFile(file, []byte(`{"plugins":["other","`+row+`"]}`), 0o600); err != nil {
			t.Fatal(err)
		}
		var out bytes.Buffer
		err := remover{
			out: &out, findProgram: func(p string) (string, error) {
				if c.missing {
					return "", errors.New("not found")
				}
				return p, nil
			}, removeFiles: func(aiClient) (bool, error) { return false, nil }, afterRemove: func(aiClient) []string { return nil },
			run: func(_ string, args ...string) error {
				if stays || args[len(args)-1] != row {
					return nil
				}
				return os.WriteFile(file, []byte(`{"plugins":["other"]}`), 0o600)
			},
		}.remove([]string{"opencode"})
		if stays && (err == nil || !strings.Contains(err.Error(), file)) || !stays && err != nil {
			t.Errorf("%+v: err = %v, out = %q", c, err, out.String())
		}
	}
}

// AI を選んで外したときは、ほかの AI が使う本体の写しを残し、本体の消し方も出さない。知らない名前は、常駐を止める前に断る
func TestPluginRemoveKeepsTheCopiesUnlessAllAreRemoved(t *testing.T) {
	cases := []struct {
		name    string
		ai      []string
		app     bool
		kept    bool // 写しが残る
		called  bool // プラグインを外しに行く
		out     string
		wantErr bool
	}{
		{name: "all", called: true, out: "uninstall -g matomezu"},
		{name: "all, installed with install.ps1", app: true, kept: true, called: true, out: "matomezu uninstall"},
		{name: "only the named", ai: []string{"claude"}, kept: true, called: true},
		{name: "only the named, installed with install.ps1", ai: []string{"claude"}, app: true, kept: true, called: true},
		{name: "unknown name", ai: []string{"claude", "gemini"}, kept: true, wantErr: true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			bin := filepath.Join(t.TempDir(), "bin")
			if err := os.MkdirAll(filepath.Join(bin, "1.0.0"), 0o700); err != nil {
				t.Fatal(err)
			}
			var out bytes.Buffer
			called := false
			err := pluginRemoval{
				out:           &out,
				removePlugins: func([]string) error { called = true; return nil },
				app:           c.app,
				binDir:        func() (string, error) { return bin, nil },
				tellBooksStay: func() {},
			}.remove(c.ai)
			if (err != nil) != c.wantErr {
				t.Errorf("err = %v", err)
			}
			if _, serr := os.Stat(bin); (serr == nil) != c.kept {
				t.Errorf("the copies are kept: %v, want %v", serr == nil, c.kept)
			}
			if called != c.called {
				t.Errorf("went on to remove the plugins: %v, want %v", called, c.called)
			}
			if c.out == "" && out.Len() > 0 || !strings.Contains(out.String(), c.out) {
				t.Errorf("out = %q, want %q", out.String(), c.out)
			}
		})
	}
}
