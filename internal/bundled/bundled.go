// Package bundled は、実行ファイルに埋め込む同梱プラグイン（ビルドした zip）。
// zip はビルドの前に pack-plugin が zips に作り（scripts/go-build.ts）、コミットしない。zips の置き石（.keep）だけをコミットし、zip が無くてもビルドできる
package bundled

import (
	"embed"
	"io/fs"
)

//go:embed all:zips
var zips embed.FS

// FS は、埋め込んだ同梱プラグインの zip の fs（根に *.zip）
func FS() fs.FS {
	sub, err := fs.Sub(zips, "zips")
	if err != nil {
		panic(err)
	}
	return sub
}
