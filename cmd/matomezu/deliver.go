package main

// 渡すコマンド（matomezu <AI の名前> deliver）: watch と mcp に -- のあとで渡す、AI のプログラムに起こす知らせを渡すコマンドのうち、本体に組み込んだ物。
// 中身は clients/<AI の名前> の Go のパッケージが持ち、AI ごとのサブコマンド（clients_<AI の名前>.go）がそれを呼ぶ。ここは終わりの値に写す共の部分

import (
	"context"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// deliverWith は、標準入力の本文を MATOMEZU_SESSION の会話に hand で渡し、結果を終わりの値に写す（渡せた 0・会話が無い 3・起こせたが本文は渡していない 4・失敗 1）。
// name は、誤りを標準エラーに書くときの名前
func deliverWith(name string, hand func(ctx context.Context, session, text string) (agentio.Result, error)) error {
	text, err := io.ReadAll(os.Stdin)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	got, err := hand(ctx, os.Getenv("MATOMEZU_SESSION"), string(text))
	if err != nil {
		fmt.Fprintln(os.Stderr, name+":", err)
	}
	switch got {
	case agentio.Delivered:
		return nil
	case agentio.Absent:
		os.Exit(deliverAbsentExit)
	case agentio.Woken:
		os.Exit(deliverWokenExit)
	}
	os.Exit(1)
	return nil
}
