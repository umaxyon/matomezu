package plugin

import (
	_ "embed"
	"strings"
)

// apiVersionFile は、プラグイン API の版（semver）。scripts/plugin-sdk.ts も同じファイルを読み、開発者プロジェクトに配るパッケージの版にする
//
//go:embed api-version.txt
var apiVersionFile string

// APIVersion は、このホストのプラグイン API の版
var APIVersion = strings.TrimSpace(apiVersionFile)
