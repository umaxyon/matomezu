package deliver

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// socketDir は、ソケットを置く一時フォルダ（テストの終わりに消す）。t.TempDir はテストの名前を含み、
// macOS ではソケットのパスの上限（104 バイト）を超えて bind が失敗するので、短い名前で作る
func socketDir(t *testing.T) string {
	t.Helper()
	dir, err := os.MkdirTemp("", "mzd")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	return dir
}

// fakeAppServer は、会話 loaded を持つ偽の app-server を、ソケット socket で待ち受ける。turn/start で受けた物を started に入れる
func fakeAppServer(t *testing.T, socket string, loaded func() []string, started chan<- map[string]any) {
	t.Helper()
	ln, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer c.CloseNow()
		ctx := r.Context()
		var name any = "previous"
		for {
			_, b, err := c.Read(ctx)
			if err != nil {
				return
			}
			var req struct {
				ID     *int           `json:"id"`
				Method string         `json:"method"`
				Params map[string]any `json:"params"`
			}
			_ = json.Unmarshal(b, &req)
			if req.ID == nil {
				continue
			}
			var result any = map[string]any{}
			switch req.Method {
			case "thread/loaded/list":
				result = map[string]any{"data": loaded()}
			case "thread/read":
				result = map[string]any{"thread": map[string]any{"id": req.Params["threadId"], "name": name}}
			case "thread/name/set":
				name = req.Params["name"]
				started <- req.Params
			case "turn/start":
				started <- req.Params
				result = map[string]any{"turn": map[string]any{"id": "t1"}}
			}
			// 答えの前に知らせを 1 つ挟む（読み捨てられること）
			note, _ := json.Marshal(map[string]any{"method": "thread/status/changed", "params": map[string]any{}})
			_ = c.Write(ctx, websocket.MessageText, note)
			out, _ := json.Marshal(map[string]any{"id": *req.ID, "result": result})
			_ = c.Write(ctx, websocket.MessageText, out)
		}
	})}
	go func() { _ = srv.Serve(ln) }()
	t.Cleanup(func() { _ = srv.Close() })
}

// 会話を持つ app-server には turn/start の toolOutput で本文を渡し、持たない app-server とソケットの無い所は Absent
func TestDeliver(t *testing.T) {
	dir := socketDir(t)
	socket := filepath.Join(dir, "s.sock")
	started := make(chan map[string]any, 1)
	fakeAppServer(t, socket, func() []string { return []string{"T1"} }, started)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if got, err := Deliver(ctx, socket, "T1", "hello", "v1"); got != agentio.Delivered {
		t.Fatalf("deliver = %s, %v", got, err)
	}
	p := <-started
	out, _ := p["toolOutput"].(map[string]any)
	if p["threadId"] != "T1" || out["output"] != "hello" || out["name"] != toolName {
		t.Fatalf("turn/start = %v", p)
	}
	if got, _ := Deliver(ctx, socket, "T2", "hello", "v1"); got != agentio.Absent {
		t.Fatalf("other conversation = %s", got)
	}
	if got, _ := Deliver(ctx, filepath.Join(dir, "none.sock"), "T1", "hello", "v1"); got != agentio.Absent {
		t.Fatalf("no socket = %s", got)
	}
}

func TestDeliverWaitsForTheConversationToLoad(t *testing.T) {
	t.Parallel()
	socket := filepath.Join(socketDir(t), "s.sock")
	started := make(chan map[string]any, 2)
	var checks atomic.Int32
	fakeAppServer(t, socket, func() []string {
		if checks.Add(1) == 1 {
			return []string{"other"}
		}
		return []string{"other", "T1"}
	}, started)
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	if got, err := Deliver(ctx, socket, "T1", "hello", "v1"); got != agentio.Delivered || err != nil {
		t.Fatalf("deliver = %s, %v", got, err)
	}
	if got := <-started; got["threadId"] != "T1" || checks.Load() != 2 {
		t.Fatalf("turn/start = %v after %d checks", got, checks.Load())
	}
	if len(started) != 0 {
		t.Fatal("the turn started more than once")
	}
}

func TestLoaded(t *testing.T) {
	socket := filepath.Join(socketDir(t), "s")
	fakeAppServer(t, socket, func() []string { return []string{"A", "B"} }, nil)
	got, err := Loaded(context.Background(), socket, "1")
	if err != nil || len(got) != 2 || got[0] != "A" || got[1] != "B" {
		t.Fatalf("%v %v", got, err)
	}
	if _, err := Loaded(context.Background(), socket+"-none", "1"); err == nil {
		t.Fatal("no socket: no error")
	}
}

func TestRenameThread(t *testing.T) {
	socket := filepath.Join(socketDir(t), "titles.sock")
	changes := make(chan map[string]any, 3)
	fakeAppServer(t, socket, func() []string { return []string{"trial"} }, changes)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := RenameThread(ctx, socket, "trial", "1", ""); err == nil {
		t.Fatal("empty title")
	}
	if err := RenameThread(ctx, socket, "trial", "1", "previous"); err != nil || len(changes) != 0 {
		t.Fatal(err)
	}
	if err := RenameThread(ctx, socket, "trial", "1", "room"); err != nil || len(changes) != 1 {
		t.Fatal(err)
	}
	if change := <-changes; change["threadId"] != "trial" || change["name"] != "room" {
		t.Fatal(change)
	}
}
