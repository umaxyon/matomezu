//go:build embed

package main

import "errors"

// codexTrustHooksCmd は、リリースの実行ファイルでは何もしない（開発のテスターの物は codex_trust_hooks.go）
type codexTrustHooksCmd struct{}

func (c *codexTrustHooksCmd) Run() error {
	return errors.New("this matomezu does not have the development commands")
}
