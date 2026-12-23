//go:build embed

package main

import agyperm "github.com/umaxyon/matomezu/clients/antigravity/permission"

// リリースの実行ファイルでは、非公開の口の壊れを AI の会話へ知らせない（開発用は antigravity_perm_notice.go）

func noteAgyPermBroken(string, agyperm.HubError) {}

func clearAgyPermBroken(string) {}

func takeAgyPermBrokenNotice(string) string { return "" }
