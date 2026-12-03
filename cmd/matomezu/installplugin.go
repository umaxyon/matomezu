package main

// 追加プラグインを入れる・外す（matomezu install-plugin <フォルダ>・uninstall-plugin <id>）: 常駐に頼み、常駐が保管庫フォルダの plugins に写す・消す。
// 入れた物は無効で足し、利用者が設定の「プラグイン」で有効にする。常駐が立っていなければ立てる

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"path/filepath"

	"github.com/umaxyon/matomezu/internal/home"
)

type installPluginCmd struct {
	Folder string `arg:"" help:"The developer project folder of the plugin (with matomezu.json). It is copied into the vault; installing again replaces it and turns it off." type:"existingdir"`
}

type uninstallPluginCmd struct {
	ID string `arg:"" help:"The id of the installed plugin (such as @you/hello)."`
}

// Run は、フォルダを常駐に渡して入れ、有効にする所を出す
func (c *installPluginCmd) Run() error {
	dir, err := filepath.Abs(c.Folder)
	if err != nil {
		return err
	}
	s, err := pluginServer()
	if err != nil {
		return err
	}
	id, err := askPlugins(s, "api/plugins/install", map[string]string{"dir": dir})
	if err != nil {
		return err
	}
	fmt.Printf("Installed the plugin %s. It is off: turn it on in Settings > Plugins on the screen.\n", id)
	return nil
}

// Run は、入れた追加プラグインを常駐に外させる
func (c *uninstallPluginCmd) Run() error {
	s, err := pluginServer()
	if err != nil {
		return err
	}
	if _, err := askPlugins(s, "api/plugins/uninstall", map[string]string{"id": c.ID}); err != nil {
		return err
	}
	fmt.Printf("Uninstalled the plugin %s.\n", c.ID)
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
	b, err := json.Marshal(body)
	if err != nil {
		return "", err
	}
	out, _, _, err := send(s, http.MethodPost, path, b, nil)
	if err != nil {
		return "", err
	}
	var done struct {
		OK     bool   `json:"ok"`
		ID     string `json:"id"`
		Reason string `json:"reason"`
	}
	if err := json.Unmarshal(out, &done); err != nil {
		return "", err
	}
	if !done.OK {
		return "", errors.New(done.Reason)
	}
	return done.ID, nil
}
