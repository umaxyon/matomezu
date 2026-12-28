// Package deliver は、Codex の会話に matomezu の起こす知らせを渡す（matomezu codex deliver の中身）。
// 会話を持つ Codex の app-server（daemon）の制御ソケット（<CODEX_HOME>/app-server-control/app-server-control.sock）に WebSocket でつなぎ、
// initialize・initialized のあと、thread/loaded/list でその app-server が会話を持つかを確かめ、turn/start の toolOutput で本文を渡す。
// 入力を待っている会話はそれで動き出し、生成中の会話には同じターンに足される。
// 接続や会話の読み込みは少し待つ。確認できなければ Absent と答え、matomezu が次の呼び出しの結果で渡す。
// turn/start で失敗したときは Failed。matomezu の常駐やほかのパッケージは読まない（共に使う形の clients/agentio は除く）。
// 同じソケットで、フックの承認の様子を読み（ThreadHooks・Request。join の答えに、フックが止まっている事を添えるため）、
// 承認を書く（Request。matomezu update と plugin install が、開いている会話にも承認を読み直させるため）
package deliver

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"time"

	"github.com/coder/websocket"
	"github.com/umaxyon/matomezu/clients/agentio"
)

// toolName は、toolOutput の名前（Codex の会話の記録に、この名前のツールの結果として残る）
const toolName = "matomezu_notice"

// ClientName は、app-server に名乗る名前。
// 共有の app-server に最初につなぐと、そのあと端末の Codex が作る会話の記録の originator もこの名前になる（program の InTerminal が見る）
const ClientName = "matomezu"

const (
	readyTimeout = 2 * time.Second
	readyRetry   = 150 * time.Millisecond
)

// SocketPath は、CODEX_HOME（空なら ~/.codex）の app-server の制御ソケット
func SocketPath(codexHome string) string {
	if codexHome == "" {
		home, _ := os.UserHomeDir()
		codexHome = filepath.Join(home, ".codex")
	}
	return filepath.Join(codexHome, "app-server-control", "app-server-control.sock")
}

// Deliver は、ソケット socket の app-server が持つ会話 thread に、本文 text を渡す。version は名乗る matomezu の版
func Deliver(ctx context.Context, socket, thread, text, version string) (agentio.Result, error) {
	if thread == "" {
		return agentio.Absent, errors.New("no session id of the conversation")
	}
	rpc, err := waitForThread(ctx, socket, thread, version)
	if err != nil {
		return agentio.Absent, err
	}
	defer rpc.conn.CloseNow()
	if _, err := rpc.call(ctx, "turn/start", map[string]any{
		"threadId":   thread,
		"input":      []any{},
		"toolOutput": map[string]any{"name": toolName, "output": text},
	}); err != nil {
		return agentio.Failed, err
	}
	_ = rpc.conn.Close(websocket.StatusNormalClosure, "")
	return agentio.Delivered, nil
}

// ThreadHooks は、ソケット socket の app-server が持つ会話 thread から見た、フックの一覧（hooks/list の答え。承認の様子は、その会話が持っている物）
func ThreadHooks(ctx context.Context, socket, thread, version string) (json.RawMessage, error) {
	if thread == "" {
		return nil, errors.New("no session id of the conversation")
	}
	rpc, err := waitForThread(ctx, socket, thread, version)
	if err != nil {
		return nil, err
	}
	defer rpc.conn.Close(websocket.StatusNormalClosure, "")
	return rpc.call(ctx, "hooks/list", map[string]any{"threadId": thread})
}

func socketClient(socket string) *http.Client {
	return &http.Client{Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}}
}

// Request は、ソケット socket の app-server に、名乗ってから頼み method を 1 つ送り、答えの result を返す（会話は要らない）
func Request(ctx context.Context, socket, version, method string, params any) (json.RawMessage, error) {
	client := socketClient(socket)
	defer client.CloseIdleConnections()
	conn, _, err := websocket.Dial(ctx, "ws://localhost/", &websocket.DialOptions{HTTPClient: client})
	if err != nil {
		return nil, err
	}
	defer conn.Close(websocket.StatusNormalClosure, "")
	conn.SetReadLimit(-1)
	rpc := &session{conn: conn}
	if _, err := rpc.call(ctx, "initialize", map[string]any{"clientInfo": map[string]string{"name": ClientName, "version": version}}); err != nil {
		return nil, err
	}
	if err := rpc.write(ctx, map[string]any{"method": "initialized"}); err != nil {
		return nil, err
	}
	return rpc.call(ctx, method, params)
}

// waitForThread は、接続を確かめている間だけ試し直す。turn/start の答えを失うとターンが始まったか分からないため、その要求はここで試し直さない
func waitForThread(ctx context.Context, socket, thread, version string) (*session, error) {
	readyCtx, cancel := context.WithTimeout(ctx, readyTimeout)
	defer cancel()
	// ソケットのファイルの有無は先に見ない（Windows の AF_UNIX のソケットは os.Stat が読めないことがある）
	client := socketClient(socket)
	defer client.CloseIdleConnections()
	for {
		rpc, err := connectToThread(readyCtx, client, thread, version)
		if err == nil {
			return rpc, nil
		}
		select {
		case <-readyCtx.Done():
			return nil, err
		case <-time.After(readyRetry):
		}
	}
}

func connectToThread(ctx context.Context, client *http.Client, thread, version string) (*session, error) {
	conn, _, err := websocket.Dial(ctx, "ws://localhost/", &websocket.DialOptions{HTTPClient: client})
	if err != nil {
		return nil, err
	}
	conn.SetReadLimit(-1)
	rpc := &session{conn: conn}
	if err := rpc.checkThread(ctx, thread, version); err != nil {
		_ = conn.CloseNow()
		return nil, err
	}
	return rpc, nil
}

func (s *session) checkThread(ctx context.Context, thread, version string) error {
	if _, err := s.call(ctx, "initialize", map[string]any{"clientInfo": map[string]string{"name": ClientName, "version": version}}); err != nil {
		return err
	}
	if err := s.write(ctx, map[string]any{"method": "initialized"}); err != nil {
		return err
	}
	got, err := s.call(ctx, loadedMethod, map[string]any{})
	if err != nil {
		return err
	}
	loaded, err := loadedThreads(got)
	if err != nil {
		return err
	}
	if !slices.Contains(loaded, thread) {
		return fmt.Errorf("the app-server does not have conversation %s", thread)
	}
	return nil
}

// loadedMethod は、app-server が今持っている会話の一覧の頼み
const loadedMethod = "thread/loaded/list"

// loadedThreads は、loadedMethod の答え result の会話の id
func loadedThreads(result json.RawMessage) ([]string, error) {
	var list struct {
		Data []string `json:"data"`
	}
	err := json.Unmarshal(result, &list)
	return list.Data, err
}

// Loaded は、ソケット socket の app-server が今持っている会話の id
func Loaded(ctx context.Context, socket, version string) ([]string, error) {
	got, err := Request(ctx, socket, version, loadedMethod, map[string]any{})
	if err != nil {
		return nil, err
	}
	return loadedThreads(got)
}

// session は、app-server との JSON-RPC のやり取り 1 つ
type session struct {
	conn *websocket.Conn
	next int
}

func (s *session) write(ctx context.Context, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return s.conn.Write(ctx, websocket.MessageText, b)
}

// call は、頼み method を送り、同じ id の答えの result を返す（間に届く知らせは読み捨てる）
func (s *session) call(ctx context.Context, method string, params any) (json.RawMessage, error) {
	s.next++
	id := s.next
	if err := s.write(ctx, map[string]any{"id": id, "method": method, "params": params}); err != nil {
		return nil, err
	}
	for {
		_, b, err := s.conn.Read(ctx)
		if err != nil {
			return nil, err
		}
		var answer struct {
			ID     *int            `json:"id"`
			Result json.RawMessage `json:"result"`
			Error  *struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if json.Unmarshal(b, &answer) != nil || answer.ID == nil || *answer.ID != id {
			continue
		}
		if answer.Error != nil {
			return nil, fmt.Errorf("%s: %s", method, answer.Error.Message)
		}
		return answer.Result, nil
	}
}

// RenameThread は、接続先が実際に開いている会話だけを対象にする。名前を消す操作はしない。
func RenameThread(ctx context.Context, socket, thread, version, title string) error {
	if thread == "" || title == "" {
		return errors.New("missing thread or name")
	}
	client := socketClient(socket)
	defer client.CloseIdleConnections()
	rpc, err := connectToThread(ctx, client, thread, version)
	if err != nil {
		return err
	}
	defer rpc.conn.CloseNow()
	data, err := rpc.call(ctx, "thread/read", map[string]any{"threadId": thread, "includeTurns": false})
	if err != nil {
		return err
	}
	var result struct {
		Thread struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"thread"`
	}
	if json.Unmarshal(data, &result) != nil || result.Thread.ID != thread {
		return errors.New("unknown thread")
	}
	if result.Thread.Name == title {
		return nil
	}
	_, err = rpc.call(ctx, "thread/name/set", map[string]string{"threadId": thread, "name": title})
	return err
}
