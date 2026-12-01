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
	// 常駐が立っていると start は --plugin を読まないので、止めてから立て直す
	fmt.Fprintf(out, "  cd %s\n  bun install\n  bun test\n  matomezu stop\n  matomezu start --plugin .\n", folder)
	return nil
}
