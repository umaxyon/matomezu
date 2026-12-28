package main

// 話しかけのフック（talked）とモデルのフック（model）のコマンドと、フックが標準入力と常駐に触る所。フックの中身は clients/agenthook。
//
// talked は、AI の話しかけのフック（Claude Code・Codex の UserPromptSubmit）が標準入力に渡す JSON を読む。
// --format split は、AI の側の部品（opencode のプラグインなど）が、その AI のプログラムでの見せ方・渡し方を決めるための形。
//
// model は、AI の SessionStart と PostModelSwitch のフックが標準入力に渡す JSON を読む（モデルは参加者の様子に出す）。
// Claude Code では、ツールを使い終えた・ターンが終わったフックも知らせる（claudeModelNow）。
//
// どちらも、フックが --host で渡す AI のプログラム（Claude Code など）のプロセス id を添える。常駐は、セッション id が変わったとき（/clear など）、
// 同じプロセス id の参加者に新しいセッション id を結び直す

import (
	"context"
	"io"
	"net/http"
	"os"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

type talkedCmd struct {
	Context string `help:"Text the hook adds to what it tells AI (such as the output of annotations). It is printed as it is when there is nothing to say as JSON."`
	Host    string `help:"Process id of AI's host program (such as Claude Code). The server ties a new session id of the same process to its participant (after /clear)."`
	Format  string `default:"hook" enum:"hook,split" help:"Shape of the answer: hook (the hook's JSON that Claude Code and Codex read; --context as it is when there is nothing else to say) or split (one JSON for any AI program: message to show the user, forAi to add to what AI reads this turn, sessionTitle for the conversation; nothing when all are empty)."`
	Woken   bool   `help:"The turn was started by a wake notice (such as matomezu deliver), not by the user talking."`
}

type modelCmd struct {
	Host string `help:"Process id of AI's host program (such as Claude Code). The server ties a new session id of the same process to its participant (after /clear)."`
}

// Run は、AI のターンの始まりを常駐に知らせる（AI のフックが呼ぶ。フックの JSON が標準入力に来る）。
// 常駐を立てず、立っていない・答えないときは何もしない（AI のターンを止めない。--context があればそれだけ書く）
func (c *talkedCmd) Run() error {
	hook := stdinHook()
	hook.Host = c.Host
	hook.Woken = c.Woken
	agenthook.Talked(os.Stdout, hook, c.Context, c.Format, runningAPI(aiwire.TalkedPath))
	return nil
}

// Run は、AI のセッションのモデルを常駐に知らせる（AI のフックが呼ぶ。フックの JSON が標準入力に来る）。
// 常駐を立てず、立っていない・答えないときは何もしない
func (c *modelCmd) Run() error {
	hook := stdinHook()
	hook.Host = c.Host
	agenthook.SendModel(hook, runningAPI(aiwire.ModelPath))
	return nil
}

// stdinHookBytes は、標準入力に来たフックの入力（端末なら読まない）
func stdinHookBytes() []byte {
	if st, err := os.Stdin.Stat(); err != nil || st.Mode()&os.ModeCharDevice != 0 {
		return nil
	}
	b, _ := io.ReadAll(io.LimitReader(os.Stdin, 16<<20))
	return b
}

// stdinHook は、標準入力に来たフックの JSON（端末なら読まない）
func stdinHook() agenthook.Input {
	if in, err := os.Stdin.Stat(); err == nil && in.Mode()&os.ModeCharDevice == 0 {
		return agenthook.ReadInput(os.Stdin)
	}
	return agenthook.Input{}
}

// runningAPI は、立っている常駐の POST path を呼ぶ口（立っていなければ nil。常駐を立てない）
func runningAPI(path string) agenthook.API {
	h, err := openHome()
	if err != nil {
		return nil
	}
	s, err := running(h)
	if err != nil || s == nil {
		return nil
	}
	return func(body []byte) ([]byte, error) {
		out, _, _, err := send(s, http.MethodPost, path, body, nil)
		return out, err
	}
}

// permissionAPI は、常駐に、利用者が画面で答えるのを待ってもらう口（待つ長さは渡した ctx だけで決まる。常駐が立っていなければ nil）
func permissionAPI() agenthook.PermissionWaiter {
	h, err := openHome()
	if err != nil {
		return nil
	}
	s, err := running(h)
	if err != nil || s == nil {
		return nil
	}
	return func(ctx context.Context, body []byte) ([]byte, error) {
		return waitFor(ctx, s, http.MethodPost, aiwire.PermissionWaitPath, body)
	}
}
