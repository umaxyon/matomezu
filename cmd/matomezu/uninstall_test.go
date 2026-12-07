package main

import (
	"errors"
	"slices"
	"testing"
)

// 外す順と、途中で止まる所: プラグインが残るうちは本体を消さず（--force なら消す）、常駐が止まらなければ失敗で伝える
func TestUninstall(t *testing.T) {
	all := []string{"plugins", "path", "app", "server"}
	for _, c := range []struct {
		name    string
		force   bool
		left    []string
		fails   string
		ran     []string
		wantErr bool
	}{
		{name: "all", ran: all},
		{name: "the plugins cannot be reached", fails: "plugins", ran: []string{"plugins"}, wantErr: true},
		{name: "a plugin stays", left: []string{"codex"}, ran: []string{"plugins"}, wantErr: true},
		{name: "a plugin stays, forced", force: true, left: []string{"codex"}, ran: all},
		{name: "PATH", fails: "path", ran: []string{"plugins", "path"}, wantErr: true},
		{name: "the server does not stop", fails: "server", ran: all, wantErr: true},
	} {
		t.Run(c.name, func(t *testing.T) {
			var ran []string
			step := func(name string) func() error {
				return func() error {
					ran = append(ran, name)
					if name == c.fails {
						return errors.New("failed")
					}
					return nil
				}
			}
			u := uninstaller{
				removePlugins: func() ([]string, error) {
					return c.left, step("plugins")()
				},
				leavePath: step("path"), removeApp: step("app"), stopServer: step("server"),
			}
			if err := u.uninstall(c.force); (err != nil) != c.wantErr {
				t.Errorf("err = %v", err)
			}
			if !slices.Equal(ran, c.ran) {
				t.Errorf("ran %q; want %q", ran, c.ran)
			}
		})
	}
}
