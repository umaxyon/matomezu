package main

// 追加プラグインをほかの人に渡す zip（--dir なら npm に出すフォルダ）にまとめる（matomezu pack-plugin <フォルダ>）: 常駐は使わず、ホストのエンジンから借りる名前の表を得て、zip を書く

import (
	"fmt"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

type packPluginCmd struct {
	Folder string `arg:"" help:"The developer project folder of the plugin (with matomezu.json)." type:"existingdir"`
	Out    string `help:"The zip to write (replaced if it exists). Without it: <scope>-<name>-<version>.zip in this directory." xor:"out"`
	Dir    string `help:"Write a folder to publish to npm instead of a zip: the same contents with a package.json (it must be empty or not exist yet)." xor:"out"`
}

// Run は、開発者プロジェクトを zip にまとめ、書いた所を出す
func (c *packPluginCmd) Run() error {
	eng, err := engine.New()
	if err != nil {
		return err
	}
	if c.Dir != "" {
		if err := plugin.PackDir(c.Folder, c.Dir, eng.Modules()); err != nil {
			return err
		}
		fmt.Printf("Wrote %s. Publish it with npm publish in that folder.\n", c.Dir)
		return nil
	}
	out, err := plugin.Pack(c.Folder, c.Out, eng.Modules())
	if err != nil {
		return err
	}
	fmt.Printf("Wrote %s. To install it, open Settings > Plugins on the screen and install the zip.\n", out)
	return nil
}
