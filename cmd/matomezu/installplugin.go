package main

// 追加プラグインを入れる・外す（matomezu install-plugin <場所|npm の名前|URL>・uninstall-plugin <id>）: 常駐に頼み、常駐が取ってきて保管庫フォルダの plugins に写す・消す。
// 入れた物は無効で足し、利用者が設定の「プラグイン」で有効にする。常駐が立っていなければ立てる

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"

	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/plugin"
)

type installPluginCmd struct {
	Source    string `arg:"" help:"Where to install the plugin from: a folder (with matomezu.json), a zip or a tgz on this machine, an npm package (@you/hello or @you/hello@1.2.0), or an https URL of a zip or a tgz. It is copied into the vault; installing again replaces it and turns it off."`
	Downgrade bool   `help:"Install it even when it is older than the installed version."`
}

type uninstallPluginCmd struct {
	ID string `arg:"" help:"The id of the installed plugin (such as @you/hello)."`
}

// Run は、インストール元を常駐に渡して入れ、有効にする所を出す。場所は、打った所からの道を絶対パスにして渡す
func (c *installPluginCmd) Run() error {
	src := plugin.SourceFromText(c.Source, func(p string) bool {
		_, err := os.Stat(p)
		return err == nil
	})
	if src.Kind == plugin.OriginPath {
		abs, err := filepath.Abs(src.Path)
		if err != nil {
			return err
		}
		src.Path = abs
	}
	s, err := pluginServer()
	if err != nil {
		return err
	}
	id, err := askPlugins(s, "api/plugins/install", map[string]any{"source": src, "downgrade": c.Downgrade})
	if err != nil {
		return err
	}
	fmt.Printf("Installed the plugin %s. It is off: turn it on in Settings > Plugins on the screen.\n", id)
	return nil
}

// Run は、入れた追加プラグインを常駐に外させる。消えた物は戻らないので、端末の利用者に訊いてから
func (c *uninstallPluginCmd) Run() error {
	return c.run(userTerminal(), pluginServer)
}

func (c *uninstallPluginCmd) run(t terminalIO, server func() (*home.Server, error)) error {
	if _, err := t.userOnly(""); err != nil {
		return err
	}
	if !t.ask(fmt.Sprintf("Uninstall the plugin %s? Its annotations and the books it published are deleted, and installing it again does not bring them back. [y/N] ", c.ID), false) {
		fmt.Fprintln(t.out, notDone)
		return nil
	}
	s, err := server()
	if err != nil {
		return err
	}
	if _, err := askPlugins(s, "api/plugins/uninstall", map[string]any{"id": c.ID}); err != nil {
		return err
	}
	fmt.Fprintf(t.out, "Uninstalled the plugin %s.\n", c.ID)
	return nil
}

// pluginServer は、この保管庫の常駐（立っていなければ立てる）。ほかの OS の常駐を使う保管庫では、フォルダの道がその OS で読めないので断る
func pluginServer() (*home.Server, error) {
	h, err := openHome()
	if err != nil {
		return nil, err
	}
	if u, err := h.ReadCounterpart(); err != nil {
		return nil, err
	} else if u != nil {
		return nil, fmt.Errorf("this vault uses the server of %s: run this command there", counterpartName(*u))
	}
	return ensure(h, devHere(serverFlags{}))
}

// askPlugins は、常駐の追加プラグインの口に body を送り、プラグインの id を返す（断られたら、その訳の error）
func askPlugins(s *home.Server, path string, body any) (string, error) {
	var done struct {
		ID string `json:"id"`
	}
	err := askServer(s, http.MethodPost, path, body, &done)
	return done.ID, err
}

// askServer は、常駐の口 path に body（nil なら送らない）を送り、{"ok", "reason"} の答えを読む。断られたら、その訳の error。ほかの項目は out に読む
func askServer(s *home.Server, method, path string, body, out any) error {
	var b []byte
	if body != nil {
		var err error
		if b, err = json.Marshal(body); err != nil {
			return err
		}
	}
	got, _, _, err := send(s, method, path, b, nil)
	if err != nil {
		return err
	}
	var done struct {
		OK     bool   `json:"ok"`
		Reason string `json:"reason"`
	}
	if err := json.Unmarshal(got, &done); err != nil {
		return err
	}
	if !done.OK {
		return errors.New(done.Reason)
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(got, out)
}
