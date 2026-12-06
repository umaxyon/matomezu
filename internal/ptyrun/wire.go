package ptyrun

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

// matomezu run（Run）と、その中の AI のプログラムのフック・渡すコマンドとのやり取り。
// matomezu run は、置き場（利用者だけが触れるフォルダ。cmd/matomezu が渡す）に自分のプロセス id の名前でソケットを置いて待つ。中のプロセスは、親をたどって当たったプロセス id の
// ソケットを使う（AI のプログラムは MCP に環境変数を継がないことがあり、共有の常駐の下のプロセスに継がれることもあるので、環境変数では渡さない）。
// 1 本の接続で 1 往復（1 行の JSON）

// request は、matomezu run に送る 1 行。Event か Text のどちらか
type request struct {
	Event   Event  `json:"event,omitempty"`
	Text    string `json:"text,omitempty"`
	Session string `json:"session,omitempty"`
}

// reply は、matomezu run の答え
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

// TypeWait は、matomezu run が文を打てるようになるのを待つ上限（渡すコマンドの持ち時間より短く）
const TypeWait = 20 * time.Second

// Notify は、ソケット socket の matomezu run に、フックの出来事 event（セッション id session）を知らせる
func Notify(ctx context.Context, socket string, event Event, session string) error {
	_, err := roundTrip(ctx, socket, request{Event: event, Session: session})
	return err
}

// Type は、ソケット socket の matomezu run に、セッション id session の会話へ文 text を打つよう頼む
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

// SocketPath は、置き場 dir の、プロセス id pid の matomezu run のソケットのパス
func SocketPath(dir string, pid int) string {
	return filepath.Join(dir, strconv.Itoa(pid)+".sock")
}

// FindSocket は、置き場 dir で、親の列 ancestors（近い順のプロセス id）のうち、つながる matomezu run のソケットがある最初の物のパス（無ければ空）。
// 置き場が自分の物で、ほかの利用者が触れないときだけ探す。つながらないソケット（matomezu run が片付けずに終わった残り）は飛ばす
func FindSocket(dir string, ancestors func() []int) string {
	if dir == "" || ownDir(dir) != nil {
		return ""
	}
	for _, pid := range ancestors() {
		path := SocketPath(dir, pid)
		if st, err := os.Lstat(path); err != nil || st.Mode()&os.ModeSocket == 0 {
			continue
		}
		conn, err := net.DialTimeout("unix", path, time.Second)
		if err != nil {
			continue
		}
		_ = conn.Close()
		return path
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
