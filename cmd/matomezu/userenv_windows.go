package main

import (
	"os"
	"strings"

	"golang.org/x/sys/windows"
)

// fillUserEnv は、この OS の利用者の環境変数のうち、このプロセスに無い物を足す。
// 環境変数を絞ってコマンドを起動する AI のプログラムの中では USERPROFILE も無く、保管庫フォルダと matomezu run のソケットの置き場が分からない。読めなければそのまま続ける
func fillUserEnv() {
	var token windows.Token
	if windows.OpenProcessToken(windows.CurrentProcess(), windows.TOKEN_QUERY|windows.TOKEN_DUPLICATE, &token) != nil {
		return
	}
	defer token.Close()
	env, err := token.Environ(false)
	if err != nil {
		return
	}
	for _, pair := range env {
		name, value, ok := strings.Cut(pair, "=")
		if !ok || name == "" {
			continue
		}
		if _, has := os.LookupEnv(name); !has {
			_ = os.Setenv(name, value)
		}
	}
}
