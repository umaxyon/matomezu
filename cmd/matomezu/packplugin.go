package main

// 追加プラグインをほかの人に渡す zip にまとめる（matomezu pack-plugin <フォルダ>）: 常駐は使わず、ホストのエンジンから借りる名前の表を得て、zip を書く

import (
	"fmt"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

type packPluginCmd struct {
	Folder string `arg:"" help:"The developer project folder of the plugin (with matomezu.json)." type:"existingdir"`
	Out    string `help:"The zip to write (replaced if it exists). Without it: <scope>-<name>-<version>.zip in this directory."`
}

// Run は、開発者プロジェクトを zip にまとめ、書いた所を出す
func (c *packPluginCmd) Run() error {
	eng, err := engine.New()
	if err != nil {
		return err
	}
	out, err := plugin.Pack(c.Folder, c.Out, eng.Modules())
	if err != nil {
		return err
	}
	fmt.Printf("Wrote %s. To install it, open Settings > Plugins on the screen and install the zip.\n", out)
	return nil
}
