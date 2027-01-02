package program

// Codex の app-server とのやり取り: 標準入出力で立て、1 つずつ頼んで答えを受ける

import (
	"bufio"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"time"
)

// appServerCall は、Codex の app-server に 1 つ頼み、答えの result を返す
type appServerCall func(method string, params any) (json.RawMessage, error)

// appServer は、withAppServer が立てる app-server
type appServer struct {
	executable   string
	diagnostics  io.Writer
	limit        time.Duration // 打ち切るまで（0 は appServerLimit）
	experimental bool          // 試験中の頼み（キューなど）も使うと名乗る
}

// appServerLimit は、立てた app-server を打ち切るまでの、決めないときの長さ
const appServerLimit = 15 * time.Second

// withAppServer は、Codex の app-server を標準入出力で立て、名乗ってから use に頼ませ、終われば止める
func withAppServer(s appServer, use func(appServerCall) error) error {
	ctx, cancel := context.WithTimeout(context.Background(), cmp.Or(s.limit, appServerLimit))
	defer cancel()
	cmd := exec.CommandContext(ctx, s.executable, "app-server", "--listen", "stdio://")
	cmd.Stderr = s.diagnostics
	in, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		in.Close()
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	defer func() {
		in.Close()
		cancel()
		cmd.Wait()
	}()
	write := json.NewEncoder(in)
	read := bufio.NewReader(out)
	id := 0
	call := func(method string, params any) (json.RawMessage, error) {
		id++
		if err := write.Encode(map[string]any{"id": id, "method": method, "params": params}); err != nil {
			return nil, err
		}
		for {
			line, err := read.ReadBytes('\n')
			if err != nil {
				return nil, fmt.Errorf("reading Codex's %s response: %w", method, err)
			}
			var response struct {
				ID     int             `json:"id"`
				Result json.RawMessage `json:"result"`
				Error  *struct {
					Message string `json:"message"`
				} `json:"error"`
			}
			if err := json.Unmarshal(line, &response); err != nil {
				return nil, err
			}
			if response.ID != id {
				continue
			}
			if response.Error != nil {
				return nil, errors.New(response.Error.Message)
			}
			return response.Result, nil
		}
	}
	hello := map[string]any{"clientInfo": map[string]string{"name": "matomezu", "version": "1"}}
	if s.experimental {
		hello["capabilities"] = map[string]any{"experimentalApi": true}
	}
	if _, err := call("initialize", hello); err != nil {
		return err
	}
	if err := write.Encode(map[string]string{"method": "initialized"}); err != nil {
		return err
	}
	return use(call)
}
