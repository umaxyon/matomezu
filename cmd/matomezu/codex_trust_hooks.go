//go:build !embed

// 開発のテスター（scripts/main-rebuild.ts）が、写した Codex のプラグインのフォルダで matomezu のフックを承認し直すコマンド。
// リリースの実行ファイル（ビルドタグ embed）には入らない（codex_trust_hooks_off.go の空の物）

package main

import "fmt"

// codexTrustHooksCmd は、写したプラグインのフォルダで Codex のフックを承認し直す
type codexTrustHooksCmd struct {
	Bundle string `arg:"" help:"The folder the plugin was copied from (the same contents as Codex's plugin cache)."`
	Yes    bool   `help:"Trust them without asking."`
}

func (c *codexTrustHooksCmd) Run() error {
	executable, err := findProgram("codex")
	if err != nil {
		return err
	}
	ask := askYes
	if c.Yes {
		ask = func(string) bool { return true }
	}
	if text := codexTrustUpdatedHooks(codexSettingsRequest(executable), ask, c.Bundle); text != "" {
		fmt.Println(text)
	}
	return nil
}
