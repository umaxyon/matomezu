//go:build embed

package main

import agyhub "github.com/umaxyon/matomezu/clients/antigravity/hub"

// リリースの実行ファイルでは、非公開の口の壊れを AI の会話へ知らせない（開発用は antigravity_perm_notice.go）

func noteAgyPermBroken(string, agyhub.HubError) {}

func clearAgyPermBroken(string) {}

func takeAgyPermBrokenNotice(string) string { return "" }
