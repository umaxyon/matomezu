package main

import (
	"fmt"
	"io"
	"os"
	"path/filepath"

	"github.com/umaxyon/matomezu/internal/plugin"
)

type newPluginCmd struct {
	Folder string `arg:"" help:"The new folder to write the project into (it must be empty or not exist yet)."`
	ID     string `help:"The plugin id: the name of an npm package (such as @you/hello). Without it: the folder's name."`
}

// Run は、追加プラグインの開発者プロジェクトの雛形を書き、次に打つコマンドを出す
func (c *newPluginCmd) Run() error {
	return newPlugin(c.Folder, c.ID, os.Stdout)
}

func newPlugin(folder, id string, out io.Writer) error {
	if id == "" {
		id = filepath.Base(filepath.Clean(folder))
	}
	written, err := plugin.Scaffold(folder, id)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "Wrote the plugin %s (%d files) in %s. Next:\n", id, len(written), folder)
	// 入れた物は無効なので、画面の設定で有効にする。直したら入れ直す（また無効に戻る）
	fmt.Fprintf(out, "  cd %s\n  bun install\n  bun test\n  matomezu install-plugin .\n", folder)
	fmt.Fprintln(out, "Then turn it on in Settings > Plugins on the screen. After you change it, run matomezu install-plugin . again (it is turned off again).")
	fmt.Fprintln(out, "To give it to others, run matomezu pack-plugin . and give them the zip it writes.")
	return nil
}
