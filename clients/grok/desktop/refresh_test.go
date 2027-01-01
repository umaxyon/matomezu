package desktop

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

const (
	startedMine   = `{"eventId":"11","turnStarted":{"turnId":"T"}}`
	summaryDone   = `{"eventId":"12","interactionUpdate":{"summaryCompleted":{}}}`
	summaryCut    = `{"eventId":"12","interactionUpdate":{"summaryCompleted":{"fallback":true}}}`
	summaryFailed = `{"eventId":"12","interactionUpdate":{"summaryCompleted":{"failed":true}}}`
	settledMine   = `{"eventId":"13","turnSettled":{"turnId":"T","outcome":"AGENT_HOST_TURN_OUTCOME_COMPLETED"}}`
	stoppedMine   = `{"eventId":"13","turnSettled":{"turnId":"T","outcome":"AGENT_HOST_TURN_OUTCOME_INTERRUPTED"}}`
	startedOther  = `{"eventId":"8","turnStarted":{"turnId":"O"}}`
	clearedMine   = `{"eventId":"9","conversationState":{},"historyRevision":{"cause":"AGENT_HOST_HISTORY_CHANGE_CAUSE_REWRITE","turnId":"T"}}`
	clearedOther  = `{"eventId":"9","conversationState":{},"historyRevision":{"cause":"AGENT_HOST_HISTORY_CHANGE_CAUSE_REWRITE","turnId":"O"}}`
	saidMine      = `{"eventId":"12","interactionUpdate":{"userMessageAppended":{"userMessage":{"messageId":"SENT"}}}}`
	settledOther  = `{"eventId":"10","turnSettled":{"turnId":"O","outcome":"AGENT_HOST_TURN_OUTCOME_COMPLETED"}}`
)

// fakeDaemon は、daemon の代わり。流れ（AttachSession）は、つなぐたびに streams を 1 つずつ流して切る（尽きたら、切れるまで黙る）
type fakeDaemon struct {
	titles  chan map[string]string
	mu      sync.Mutex
	status  string
	sent    []map[string]any
	afters  []string
	streams [][]string
	refuse  http.HandlerFunc                                  // SendAction の代わりの答え
	noFlow  http.HandlerFunc                                  // AttachSession の代わりの答え
	list    http.HandlerFunc                                  // ListSessions の代わりの答え
	waiting int                                               // ListQueuedTurns が答える、並んでいるターンの数
	queued  func(looks int) (turns []map[string]any, ok bool) // ListQueuedTurns の代わりの答え（looks は、送ったあとに見られた回数。ok が偽なら失敗を答える）
	looks   int
	replay  bool     // つなぐたびに、初めの流れを頭から流して黙る（SENT は、送った文の id に替える）
	gone    bool     // 取り下げを頼まれても、もう始まっている
	stuck   int      // 取り下げの頼みに、はじめに失敗を答える回数
	undone  []string // 取り下げを頼まれたターン
}

func (f *fakeDaemon) serve(t *testing.T) Daemon {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	f.serveOn(t, listener)
	d := newDaemon(func(ctx context.Context) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "tcp", listener.Addr().String())
	})
	t.Cleanup(d.client.CloseIdleConnections)
	return d
}

func (f *fakeDaemon) serveOn(t *testing.T, listener net.Listener) {
	t.Helper()
	reply := func(w http.ResponseWriter, v any) { _ = json.NewEncoder(w).Encode(v) }
	mux := http.NewServeMux()
	mux.HandleFunc(daemonService+"ListSessions", func(w http.ResponseWriter, r *http.Request) {
		if f.list != nil {
			f.list(w, r)
			return
		}
		last := "7"
		f.mu.Lock()
		if f.replay && len(f.sent) > 0 && len(f.streams) > 0 {
			last = "20"
		}
		f.mu.Unlock()
		reply(w, map[string]any{"sessions": []any{map[string]any{
			"sessionId": "C", "title": "previous", "status": f.status, "lastEventId": last, "requestedModel": map[string]any{"modelId": "grok-4.7", "parameters": []any{"kept as it is"}},
		}}})
	})
	if f.titles != nil {
		mux.HandleFunc(daemonService+"SetSessionTitle", func(w http.ResponseWriter, r *http.Request) {
			var body map[string]string
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Error(err)
			}
			f.titles <- body
			reply(w, struct{}{})
		})
	}
	mux.HandleFunc(daemonService+"SendAction", func(w http.ResponseWriter, r *http.Request) {
		if f.refuse != nil {
			f.refuse(w, r)
			return
		}
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		f.mu.Lock()
		f.sent = append(f.sent, body)
		f.mu.Unlock()
		reply(w, map[string]any{"turnId": "T"})
	})
	mux.HandleFunc(daemonService+"ListQueuedTurns", func(w http.ResponseWriter, _ *http.Request) {
		f.mu.Lock()
		sent := len(f.sent) > 0
		if sent {
			f.looks++
		}
		looks := f.looks
		f.mu.Unlock()
		if sent && f.queued != nil {
			turns, ok := f.queued(looks)
			if !ok {
				w.WriteHeader(http.StatusServiceUnavailable)
				return
			}
			reply(w, map[string]any{"turns": turns})
			return
		}
		reply(w, map[string]any{"turns": make([]struct{}, f.waiting)})
	})
	mux.HandleFunc(daemonService+"CancelQueuedTurn", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			TurnID string `json:"turnId"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		f.mu.Lock()
		f.undone = append(f.undone, body.TurnID)
		stuck := len(f.undone) <= f.stuck
		f.mu.Unlock()
		if stuck {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		if f.gone {
			reply(w, struct{}{})
			return
		}
		reply(w, map[string]any{"cancelled": true})
	})
	mux.HandleFunc(daemonService+"AttachSession", func(w http.ResponseWriter, r *http.Request) {
		if f.noFlow != nil {
			f.noFlow(w, r)
			return
		}
		var body struct {
			After string `json:"lastEventId"`
		}
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw[5:], &body)
		f.mu.Lock()
		f.afters = append(f.afters, body.After)
		var events []string
		quiet := len(f.streams) == 0
		if f.replay && !quiet {
			events, quiet = slices.Clone(f.streams[0]), true
			for i := range events {
				events[i] = strings.ReplaceAll(events[i], "SENT", sentMessage(f.sent))
			}
		} else if !quiet {
			events, f.streams = f.streams[0], f.streams[1:]
		}
		f.mu.Unlock()
		w.WriteHeader(http.StatusOK)
		for _, e := range events {
			_, _ = w.Write(append(binary.BigEndian.AppendUint32([]byte{0}, uint32(len(e))), e...))
		}
		_ = http.NewResponseController(w).Flush()
		if quiet {
			<-r.Context().Done()
		}
	})
	server := httptest.NewUnstartedServer(mux)
	server.Config.Protocols = new(http.Protocols)
	server.Config.Protocols.SetUnencryptedHTTP2(true)
	_ = server.Listener.Close()
	server.Listener = listener
	server.Start()
	t.Cleanup(func() {
		server.CloseClientConnections()
		server.Close()
	})
}

// sentMessage は、送った action の並び sent の、初めの文の id（まだ無ければ空）
func sentMessage(sent []map[string]any) string {
	if len(sent) == 0 {
		return ""
	}
	return sent[0]["action"].(map[string]any)["userMessageAction"].(map[string]any)["userMessage"].(map[string]any)["messageId"].(string)
}

var quickWaits = RefreshWaits{Interval: 5 * time.Millisecond, Grace: 300 * time.Millisecond, Most: 2 * time.Second}

func TestCompact(t *testing.T) {
	for _, c := range []struct {
		name    string
		streams [][]string
		want    string // 失敗の文にある語（空なら成功）
	}{
		{"summarized", [][]string{{startedMine, summaryDone, settledMine}}, ""},
		{"cut short", [][]string{{startedMine, summaryCut, settledMine}}, ErrShortened.Error()},
		{"failed", [][]string{{startedMine, summaryFailed, settledMine}}, "summary failed"},
		{"stopped", [][]string{{startedMine, stoppedMine}}, "INTERRUPTED"},
		{"no summary", [][]string{{startedMine, settledMine}}, "without a summary"},
		{"another turn's summary is not counted", [][]string{{startedOther, summaryCut, settledOther, startedMine, summaryDone, settledMine}}, ""},
		{"only another turn's summary", [][]string{{startedOther, summaryDone, settledOther, startedMine, settledMine}}, "without a summary"},
		{"the stream is cut in the middle", [][]string{{startedMine, summaryCut}, {settledMine}}, ErrShortened.Error()},
		{"never starts", nil, "stopped without starting"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := &fakeDaemon{status: sessionIdle, streams: c.streams}
			err := f.serve(t).Compact(t.Context(), "C", quickWaits)
			if c.want == "" && err != nil || c.want != "" && (err == nil || !strings.Contains(err.Error(), c.want)) {
				t.Fatalf("err = %v, want %q", err, c.want)
			}
			if errors.Is(err, ErrShortened) != (c.want == ErrShortened.Error()) {
				t.Errorf("ErrShortened = %v", err)
			}
			f.mu.Lock()
			defer f.mu.Unlock()
			if len(f.sent) != 1 {
				t.Fatalf("sent = %v", f.sent)
			}
			raw, _ := json.Marshal(f.sent[0])
			if want := `{"action":{"summarizeAction":{}},"requestedModel":{"modelId":"grok-4.7","parameters":["kept as it is"]},"sessionId":"C","turnOptions":{"hostFiresTurnHooks":true}}`; string(raw) != want {
				t.Errorf("sent = %s", raw)
			}
			if f.afters[0] != "7" || c.name == "the stream is cut in the middle" && f.afters[1] != "12" {
				t.Errorf("afters = %v", f.afters)
			}
		})
	}
}

func TestClear(t *testing.T) {
	for _, c := range []struct {
		name    string
		streams [][]string
		waiting int
		gone    bool
		want    string // 失敗の文にある語（空なら成功）
		undone  bool   // 送った文を取り下げる
		stuck   int
	}{
		{name: "cleared, without waiting for the end of the turn", streams: [][]string{{clearedMine, startedMine}}},
		{name: "cleared after the running turn", streams: [][]string{{clearedOther, settledOther, clearedMine, startedMine}}},
		{name: "the stream is cut before the proof", streams: [][]string{{startedMine}, {clearedMine}}},
		{name: "another message waits", waiting: 1, want: ErrOthersMessage.Error()},
		{name: "another turn starts first", streams: [][]string{{startedOther}}, want: ErrOthersMessage.Error(), undone: true},
		{name: "another turn starts first, too late to withdraw", streams: [][]string{{startedOther, clearedMine}}, gone: true, undone: true},
		{name: "another turn starts first, withdrawn at the second try", streams: [][]string{{startedOther, settledOther, clearedMine}}, stuck: 1, want: ErrOthersMessage.Error(), undone: true},
		{name: "another turn starts first, withdrawn only at the end", streams: [][]string{{startedOther}}, stuck: 1, want: ErrOthersMessage.Error(), undone: true},
		{name: "the history is not replaced", streams: [][]string{{startedMine, clearedOther}}, want: ErrNotCleared.Error()},
		{name: "ends without the proof", streams: [][]string{{startedMine, settledMine}}, want: ErrNotCleared.Error()},
		{name: "ends before it starts", streams: [][]string{{settledMine}}, want: "before it started", undone: true},
		{name: "never starts", want: "stopped without starting", undone: true},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := &fakeDaemon{status: sessionIdle, streams: c.streams, waiting: c.waiting, gone: c.gone, stuck: c.stuck}
			err := f.serve(t).Clear(t.Context(), "C", "go on", nil, quickWaits)
			if c.want == "" && err != nil || c.want != "" && (err == nil || !strings.Contains(err.Error(), c.want)) {
				t.Fatalf("err = %v, want %q", err, c.want)
			}
			f.mu.Lock()
			defer f.mu.Unlock()
			if (len(f.undone) > 0) != c.undone || c.undone && f.undone[0] != "T" {
				t.Errorf("withdrawn = %v", f.undone)
			}
			if c.waiting > 0 {
				if len(f.sent) != 0 {
					t.Errorf("sent = %v", f.sent)
				}
				return
			}
			message := f.sent[0]["action"].(map[string]any)["userMessageAction"].(map[string]any)["userMessage"].(map[string]any)
			if id, _ := message["messageId"].(string); len(id) != 36 || id[14] != '4' {
				t.Errorf("message id = %q", id)
			}
			delete(message, "messageId")
			raw, _ := json.Marshal(f.sent)
			if want := `[{"action":{"userMessageAction":{"userMessage":{"text":"go on"}}},"baseHistory":{},"requestedModel":{"modelId":"grok-4.7","parameters":["kept as it is"]},"sessionId":"C","turnOptions":{"hostFiresTurnHooks":true}}]`; string(raw) != want {
				t.Errorf("sent = %s", raw)
			}
		})
	}
}

// 送った文の答えが届かなくても、並んだ文を見つけて、届いたときと同じに見届けるか取り下げる
func TestClearUnanswered(t *testing.T) {
	const late = "stopped without starting"
	for _, c := range []struct {
		name    string
		from    int // この回数だけ見られてから、送った文が並ぶ（0 なら並ばない）
		broken  int // はじめに、並びを答えられない回数
		status  int // 送った文への答え（0 なら答えない）
		gone    bool
		streams [][]string
		want    string // 失敗の文にある語（空なら成功）
		undone  bool
	}{
		{name: "in the queue, then cleared", from: 1, streams: [][]string{{clearedMine}}},
		{name: "put in the queue late", from: 3, want: late, undone: true},
		{name: "the queue cannot be read at first", from: 1, broken: 2, want: late, undone: true},
		{name: "another turn starts first", from: 1, streams: [][]string{{startedOther}}, want: ErrOthersMessage.Error(), undone: true},
		{name: "too late to withdraw, then cleared", from: 1, gone: true, streams: [][]string{{startedOther, clearedMine}}, undone: true},
		{name: "fails after it was put in the queue", from: 1, status: http.StatusServiceUnavailable, want: late, undone: true},
		{name: "started at once, without waiting in the queue", streams: [][]string{{clearedMine, startedMine, saidMine}}},
		{name: "another message started", streams: [][]string{{startedOther, `{"eventId":"9","interactionUpdate":{"userMessageAppended":{"userMessage":{"messageId":"other"}}}}`}}, want: "SendAction"},
		{name: "canceled after it was put in the queue", from: 1, status: statusCanceled, want: late, undone: true},
		{name: "never in the queue", want: "SendAction"},
		{name: "refused", from: 1, status: http.StatusBadRequest, want: "SendAction"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := &fakeDaemon{status: sessionIdle, gone: c.gone, streams: c.streams, replay: true}
			f.refuse = func(w http.ResponseWriter, r *http.Request) {
				var body map[string]any
				_ = json.NewDecoder(r.Body).Decode(&body)
				f.mu.Lock()
				f.sent = append(f.sent, body)
				f.mu.Unlock()
				if c.status != 0 {
					w.WriteHeader(c.status)
					return
				}
				<-r.Context().Done()
			}
			f.queued = func(looks int) ([]map[string]any, bool) {
				f.mu.Lock()
				defer f.mu.Unlock()
				turns := []map[string]any{{"turnId": "O", "action": map[string]any{"summarizeAction": struct{}{}}}}
				if c.from > 0 && looks >= c.from {
					turns = append(turns, map[string]any{"turnId": "T", "action": f.sent[0]["action"]})
				}
				return turns, looks > c.broken
			}
			err := f.serve(t).Clear(t.Context(), "C", "go on", nil, quickWaits)
			if c.want == "" && err != nil || c.want != "" && (err == nil || !strings.Contains(err.Error(), c.want)) {
				t.Fatalf("err = %v, want %q", err, c.want)
			}
			f.mu.Lock()
			defer f.mu.Unlock()
			if (len(f.undone) > 0) != c.undone || c.undone && f.undone[0] != "T" {
				t.Errorf("withdrawn = %v", f.undone)
			}
			if c.name == "never in the queue" && len(f.afters) > 0 {
				t.Errorf("attached to a conversation that did not move: %v", f.afters)
			}
			if c.status == http.StatusBadRequest && f.looks > 0 {
				t.Errorf("looked %d times after a refusal", f.looks)
			}
		})
	}
}

func TestClearSendsTheDecoration(t *testing.T) {
	t.Parallel()
	f := &fakeDaemon{status: sessionIdle, streams: [][]string{{clearedMine, startedMine}}}
	if err := f.serve(t).Clear(t.Context(), "C", "go on", TurnDecoration{"webFetchEnabled": false}, quickWaits); err != nil {
		t.Fatal(err)
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if raw, _ := json.Marshal(f.sent[0]["requestContextDecoration"]); string(raw) != `{"webFetchEnabled":false}` {
		t.Errorf("decoration = %s", raw)
	}
}

// 前のターンが動いている間は、始まらなくても失敗と見ない
func TestRefreshWaitsForTheRunningTurn(t *testing.T) {
	t.Parallel()
	f := &fakeDaemon{status: "AGENT_HOST_SESSION_STATUS_RUNNING"}
	ctx, cancel := context.WithTimeout(t.Context(), 3*quickWaits.Grace)
	defer cancel()
	if err := f.serve(t).Compact(ctx, "C", quickWaits); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v", err)
	}
}

func TestUnsupported(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		refuse http.HandlerFunc
		want   bool
	}{
		"unknown call": {func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNotFound) }, true},
		"unimplemented": {func(w http.ResponseWriter, _ *http.Request) {
			http.Error(w, `{"code":"unimplemented"}`, http.StatusNotImplemented)
		}, true},
		"unknown conversation": {func(w http.ResponseWriter, _ *http.Request) {
			http.Error(w, `{"code":"not_found"}`, http.StatusNotFound)
		}, false},
	} {
		f := &fakeDaemon{status: sessionIdle, refuse: c.refuse}
		if err := f.serve(t).Compact(t.Context(), "C", quickWaits); err == nil || Unsupported(err) != c.want {
			t.Errorf("%s: err = %v, unsupported = %v", name, err, Unsupported(err))
		}
	}
}

// 流れの呼び出しを知らない daemon では、待たずにそう分かる。ほかの理由で切れ続けたら、その理由を添えて失敗にする
func TestCompactTellsWhyTheStreamIsCut(t *testing.T) {
	t.Parallel()
	f := &fakeDaemon{status: sessionIdle, noFlow: func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNotFound) }}
	if err := f.serve(t).Compact(t.Context(), "C", quickWaits); !Unsupported(err) {
		t.Errorf("unknown call: %v", err)
	}
	f = &fakeDaemon{status: sessionIdle, noFlow: func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, `{"code":"internal","message":"broken"}`, http.StatusInternalServerError)
	}}
	if err := f.serve(t).Compact(t.Context(), "C", quickWaits); err == nil || Unsupported(err) || !strings.Contains(err.Error(), "broken") {
		t.Errorf("broken stream: %v", err)
	}
}

// 会話の無い daemon・要る項目の無い答え・つながらない口では、読めない
func TestDaemonSession(t *testing.T) {
	t.Parallel()
	if _, err := (&fakeDaemon{status: sessionIdle}).serve(t).session(t.Context(), "C"); err != nil {
		t.Errorf("known conversation: %v", err)
	}
	if _, err := (&fakeDaemon{status: sessionIdle}).serve(t).session(t.Context(), "X"); err == nil {
		t.Error("another conversation was read")
	}
	if _, err := (&fakeDaemon{}).serve(t).session(t.Context(), "C"); err == nil {
		t.Error("an answer without the status was read")
	}
	if _, err := UserDaemon(t.TempDir()).session(t.Context(), "C"); err == nil {
		t.Error("read without a daemon")
	}
}

func TestRefreshesOf(t *testing.T) {
	home := t.TempDir()
	if got := daemonVersion(home); got != "" {
		t.Errorf("no file: %q", got)
	}
	if err := os.MkdirAll(appDir(home), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(appDir(home), "daemon.json"), []byte(`{"pid":1,"cursorVersion":"3.36.4"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := daemonVersion(home); got != "3.36.4" {
		t.Errorf("version = %q", got)
	}
	for version, want := range map[string]bool{
		"3.36.4": true, "3.36.10": true, "3.37.0": true, "4.0.0": true,
		"3.36.3": false, "3.35.9": false, "2.99.99": false, "": false, "3.36": false, "3.36.x": false,
	} {
		if got := versionSince(version, [3]int{3, 36, 4}); got != want {
			t.Errorf("%q = %v", version, got)
		}
	}
	for _, c := range []struct {
		system, version string
		want            []Refresh
	}{
		{"windows", "3.36.4", []Refresh{RefreshClear, RefreshCompact}},
		{"darwin", "3.37.8", []Refresh{RefreshCompact}},
		{"darwin", "3.37.9", []Refresh{RefreshClear, RefreshCompact}},
		{"linux", "3.37.9", nil},
	} {
		if got := refreshesOf(c.system, c.version); !slices.Equal(got, c.want) {
			t.Errorf("%s %s = %v", c.system, c.version, got)
		}
	}
}

// 名前は、実物のパイプで確かめた形
func TestPipeName(t *testing.T) {
	const root = `C:\Users\umaxyon\.grok\agent-host-daemon`
	want := pipeName(root, "umaxyon")
	if !strings.HasPrefix(want, `\\.\pipe\grok-build-desktop-umaxyon-`) || len(want) != len(`\\.\pipe\grok-build-desktop-umaxyon-`)+12 {
		t.Errorf("name = %s", want)
	}
	if got := pipeName(strings.ToUpper(root), `HOST\umaxyon`); got != want {
		t.Errorf("name = %s, want %s", got, want)
	}
	if got := pipeName(`C:\Users\masa\.grok\agent-host-daemon`, "masa"); got != `\\.\pipe\grok-build-desktop-masa-f7eafa7d73e8` {
		t.Errorf("real name = %s", got)
	}
	if got := pipeName(root, "a b+c"); !strings.Contains(got, "-a_b_c-") {
		t.Errorf("other letters = %s", got)
	}
}

func TestSetSessionTitle(t *testing.T) {
	writes := make(chan map[string]string, 5)
	d := (&fakeDaemon{titles: writes}).serve(t)
	for _, c := range []struct {
		id, title string
		wantErr   bool
	}{
		{"C", "", true}, {"", "name", true}, {"unknown", "name", true}, {"C", "previous", false}, {"C", "部屋 作業", false},
	} {
		if err := d.SetSessionTitle(t.Context(), c.id, c.title); (err != nil) != c.wantErr {
			t.Fatal(c, err)
		}
	}
	if len(writes) != 1 {
		t.Fatal(len(writes))
	}
	if got := <-writes; got["sessionId"] != "C" || got["title"] != "部屋 作業" {
		t.Fatal(got)
	}
}
