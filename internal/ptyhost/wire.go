package ptyhost

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"time"
)

// 疑似端末の主（Run）と、その中の AI のプログラムのフック・渡すコマンドとのやり取り。
// 主は、利用者ごとのフォルダ（0700）に自分のプロセス id の名前でソケットを置いて待つ。中のプロセスは、親をたどって当たったプロセス id の
// ソケットを使う（AI のプログラムは MCP に環境変数を継がないことがあり、共有の常駐の下のプロセスに継がれることもあるので、環境変数では渡さない）。
// 1 本の接続で 1 往復（1 行の JSON）

// request は、主に送る 1 行。Event か Text のどちらか
type request struct {
	Event   Event  `json:"event,omitempty"`
	Text    string `json:"text,omitempty"`
	Session string `json:"session,omitempty"`
}

// reply は、主の答え
type reply struct {
	Result Result `json:"result,omitempty"`
}

// Result は、文を打つ頼みの結果
type Result string

const (
	Delivered Result = "delivered" // 打って送った
	Held      Result = "held"      // 待っても打てなかった（入力を待っていない・下書きがある）
	Absent    Result = "absent"    // その会話はここに無い
)

// typeWait は、主が文を打てるようになるのを待つ上限（渡すコマンドの持ち時間より短く）
const typeWait = 20 * time.Second

// Notify は、ソケット socket の主に、フックの出来事 event（セッション id session）を知らせる
func Notify(ctx context.Context, socket string, event Event, session string) error {
	_, err := roundTrip(ctx, socket, request{Event: event, Session: session})
	return err
}

// Type は、ソケット socket の主に、セッション id session の会話へ文 text を打つよう頼む
func Type(ctx context.Context, socket, session, text string) (Result, error) {
	got, err := roundTrip(ctx, socket, request{Text: text, Session: session})
	if err != nil {
		return "", err
	}
	switch got.Result {
	case Delivered, Held, Absent:
		return got.Result, nil
	}
	return "", errors.New("unknown answer: " + string(got.Result))
}

func roundTrip(ctx context.Context, socket string, req request) (reply, error) {
	conn, err := (&net.Dialer{}).DialContext(ctx, "unix", socket)
	if err != nil {
		return reply{}, err
	}
	defer conn.Close()
	if d, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(d)
	}
	b, err := json.Marshal(req)
	if err != nil {
		return reply{}, err
	}
	if _, err := conn.Write(append(b, '\n')); err != nil {
		return reply{}, err
	}
	line, err := bufio.NewReader(conn).ReadBytes('\n')
	if err != nil {
		return reply{}, err
	}
	var got reply
	if err := json.Unmarshal(line, &got); err != nil {
		return reply{}, err
	}
	return got, nil
}

// SocketDir は、主がソケットを置く、利用者ごとのフォルダ（ホームの下の .matomezu/run）。
// AI のプログラムは MCP に HOME などわずかな環境変数しか継がないことがある（Codex は XDG_RUNTIME_DIR・TMPDIR・MATOMEZU_HOME も継がない）ので、ホームだけで決める
func SocketDir() string {
	h, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(h, ".matomezu", "run")
}

// SocketPath は、プロセス id pid の主のソケットのパス
func SocketPath(pid int) string {
	return filepath.Join(SocketDir(), strconv.Itoa(pid)+".sock")
}

// FindSocket は、親の列 ancestors（近い順のプロセス id）のうち、主のソケットがある最初の物のパス（無ければ空）。
// フォルダが自分の物で、ほかの利用者が読み書きできないときだけ探す
func FindSocket(ancestors []int) string {
	if SocketDir() == "" || ownDir(SocketDir()) != nil {
		return ""
	}
	for _, pid := range ancestors {
		path := SocketPath(pid)
		if st, err := os.Lstat(path); err == nil && st.Mode()&os.ModeSocket != 0 {
			return path
		}
	}
	return ""
}

// ownDir は、dir が自分の持つフォルダで、ほかの利用者が触れないか（でなければ誤り）
func ownDir(dir string) error {
	st, err := os.Lstat(dir)
	if err != nil {
		return err
	}
	if !st.IsDir() || st.Mode().Perm()&0o077 != 0 || !ownedBySelf(st) {
		return fmt.Errorf("%s is not a folder only this user can use", dir)
	}
	return nil
}
