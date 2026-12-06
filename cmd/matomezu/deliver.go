package main

// 渡すコマンド（matomezu <AI の名前> deliver）: watch と mcp に -- のあとで渡す、AI のプログラムに起こす知らせを渡すコマンドのうち、本体に組み込んだ物。
// 中身は clients/<AI の名前> の Go のパッケージが持ち、ここはそれを呼んで、終わりの値に写すだけ（AI の種類は、どのサブコマンドかで決まる）

import (
	"context"
	"fmt"
	"io"
	"os"
	"time"

	codexdeliver "github.com/umaxyon/matomezu/clients/codex/deliver"
	opencodedeliver "github.com/umaxyon/matomezu/clients/opencode/deliver"
	"github.com/umaxyon/matomezu/internal/ptyrun"
)

type deliverCodexCmd struct{}

// Run は、標準入力の本文を、MATOMEZU_SESSION の Codex の会話に渡す。matomezu run の疑似端末の中なら、matomezu run にCLIプロンプトへ打たせる
// （打てないあいだは失敗と答え、常駐が間を置いて渡し直す）。でなければ共有の常駐（app-server）に渡す
func (deliverCodexCmd) Run() error {
	return deliverWith("codex deliver", func(ctx context.Context, session, text string) (delivered, absent bool, err error) {
		if socket := runSocket(); socket != "" {
			got, err := ptyrun.Type(ctx, socket, session, text)
			return got == ptyrun.Delivered, got == ptyrun.Absent, err
		}
		got, err := codexdeliver.Deliver(ctx, codexdeliver.SocketPath(os.Getenv("CODEX_HOME")), session, text, version)
		return got == codexdeliver.Delivered, got == codexdeliver.Absent, err
	})
}

type deliverOpencodeCmd struct{}

// Run は、標準入力の本文を、MATOMEZU_SESSION の opencode の会話に渡す
func (deliverOpencodeCmd) Run() error {
	return deliverWith("opencode deliver", func(ctx context.Context, session, text string) (delivered, absent bool, err error) {
		got, err := opencodedeliver.Deliver(ctx, opencodedeliver.ServicePath(os.Getenv("XDG_STATE_HOME")), session, text)
		return got == opencodedeliver.Delivered, got == opencodedeliver.Absent, err
	})
}

// deliverWith は、標準入力の本文を MATOMEZU_SESSION の会話に hand で渡し、結果を終わりの値に写す（渡せた 0・会話が無い 3・失敗 1）。
// name は、誤りを標準エラーに書くときの名前
func deliverWith(name string, hand func(ctx context.Context, session, text string) (delivered, absent bool, err error)) error {
	text, err := io.ReadAll(os.Stdin)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	delivered, absent, err := hand(ctx, os.Getenv("MATOMEZU_SESSION"), string(text))
	if err != nil {
		fmt.Fprintln(os.Stderr, name+":", err)
	}
	switch {
	case delivered:
		return nil
	case absent:
		os.Exit(deliverAbsentExit)
	}
	os.Exit(1)
	return nil
}
