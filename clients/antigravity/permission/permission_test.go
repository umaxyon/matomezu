package permission

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

type fakeHub struct {
	mu           sync.Mutex
	token        string
	convStatus   map[string]int
	convBody     map[string]string
	stepsStatus  map[string]int
	stepsByConv  map[string][]string // full step JSON entries per conversation
	convCalls    int
	stepsCalls   int
	lastOffsets  map[string]int
}

func newFakeHub(token string) *fakeHub {
	return &fakeHub{
		token:       token,
		convStatus:  map[string]int{},
		convBody:    map[string]string{},
		stepsStatus: map[string]int{},
		stepsByConv: map[string][]string{},
		lastOffsets: map[string]int{},
	}
}

func (f *fakeHub) handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		switch r.URL.Path {
		case "/" + getConversationPath:
			f.convCalls++
			if r.Header.Get(headerConversationCSRF) != f.token {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			var req struct {
				ConversationID string `json:"conversationId"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			st := f.convStatus[req.ConversationID]
			if st == 0 {
				st = http.StatusOK
			}
			if st != http.StatusOK {
				w.WriteHeader(st)
				_, _ = w.Write([]byte(f.convBody[req.ConversationID]))
				return
			}
			body := f.convBody[req.ConversationID]
			if body == "" {
				body = `{"state":{"runState":"RUN_STATE_IDLE"}}`
			}
			_, _ = w.Write([]byte(body))

		case "/" + getStepsPath:
			f.stepsCalls++
			if r.Header.Get(headerCodeiumCSRF) != f.token {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			var req struct {
				CascadeID  string `json:"cascadeId"`
				StepOffset int    `json:"stepOffset"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			f.lastOffsets[req.CascadeID] = req.StepOffset
			st := f.stepsStatus[req.CascadeID]
			if st == 0 {
				st = http.StatusOK
			}
			if st != http.StatusOK {
				w.WriteHeader(st)
				_, _ = w.Write([]byte(f.convBody["steps:"+req.CascadeID]))
				return
			}
			all := f.stepsByConv[req.CascadeID]
			if req.StepOffset >= len(all) {
				_, _ = w.Write([]byte(`{}`))
				return
			}
			_, _ = w.Write([]byte(`{"steps":[` + strings.Join(all[req.StepOffset:], ",") + `]}`))
		default:
			http.NotFound(w, r)
		}
	})
}

func TestNoSessionsNoRequests(t *testing.T) {
	hub := newFakeHub("secret-tok")
	srv := httptest.NewServer(hub.handler())
	defer srv.Close()

	w := New(Config{
		Address: strings.TrimPrefix(srv.URL, "http://"),
		Token:   "secret-tok",
		Client:  srv.Client(),
	})
	w.PollOnce(context.Background())
	if hub.convCalls != 0 || hub.stepsCalls != 0 {
		t.Fatalf("expected 0 calls, got conv=%d steps=%d", hub.convCalls, hub.stepsCalls)
	}
}

func TestWaitingDetectionOffsetAndReset(t *testing.T) {
	hub := newFakeHub("secret-tok")
	srv := httptest.NewServer(hub.handler())
	defer srv.Close()

	var events []string
	w := New(Config{
		Address: strings.TrimPrefix(srv.URL, "http://"),
		Token:   "secret-tok",
		Client:  srv.Client(),
		OnAsked: func(session, tool string) {
			events = append(events, "asked:"+session+":"+tool)
		},
		OnAnswered: func(session, tool string) {
			events = append(events, "answered:"+session+":"+tool)
		},
	})
	w.SetSessions([]string{"c1"})

	// IDLE の間は GetCascadeTrajectorySteps を呼ばない
	hub.convBody["c1"] = `{"state":{"runState":"RUN_STATE_IDLE"}}`
	w.PollOnce(context.Background())
	if hub.convCalls != 1 || hub.stepsCalls != 0 {
		t.Fatalf("IDLE calls: conv=%d steps=%d", hub.convCalls, hub.stepsCalls)
	}

	// RUNNING になり、先頭は DONE・バックグラウンド taskDetails 付き RUNNING・許可待ち WAITING・許可以外の WAITING
	hub.convBody["c1"] = `{"state":{"runState":"RUN_STATE_RUNNING"}}`
	hub.stepsByConv["c1"] = []string{
		`{"status":"CORTEX_STEP_STATUS_DONE"}`,
		`{"status":"CORTEX_STEP_STATUS_RUNNING","taskDetails":{"taskId":"bg-1"}}`,
		`{"status":"CORTEX_STEP_STATUS_WAITING","metadata":{"toolCall":{"id":"call_100"}},"requestedInteraction":{"permission":{"resource":{"action":"command"}}}}`,
		`{"status":"CORTEX_STEP_STATUS_WAITING","requestedInteraction":{"other":{}}}`,
	}
	w.PollOnce(context.Background())
	if !slices.Equal(events, []string{"asked:c1:call_100"}) {
		t.Fatalf("events after waiting = %v", events)
	}

	// 2 回目は同じ WAITING で重複通知しない。stepOffset は 2（DONE と taskDetails 付き RUNNING の後、WAITING の手前）に進んでいる
	w.PollOnce(context.Background())
	if hub.lastOffsets["c1"] != 2 {
		t.Fatalf("stepOffset = %d, want 2", hub.lastOffsets["c1"])
	}
	if len(events) != 1 {
		t.Fatalf("duplicate event emitted: %v", events)
	}

	// 常駐再起動を想定して ResetReported → 同じ WAITING を再送し、stepOffset は維持する
	w.ResetReported()
	w.PollOnce(context.Background())
	if hub.lastOffsets["c1"] != 2 {
		t.Fatalf("stepOffset after reset = %d, want 2", hub.lastOffsets["c1"])
	}
	if !slices.Equal(events, []string{"asked:c1:call_100", "asked:c1:call_100"}) {
		t.Fatalf("events after reset = %v", events)
	}

	// 許可されて RUNNING に遷移 → answered が届く
	hub.stepsByConv["c1"][2] = `{"status":"CORTEX_STEP_STATUS_RUNNING","metadata":{"toolCall":{"id":"call_100"}}}`
	w.PollOnce(context.Background())
	if !slices.Equal(events, []string{"asked:c1:call_100", "asked:c1:call_100", "answered:c1:call_100"}) {
		t.Fatalf("events after answered = %v", events)
	}

	// 完了して stepOffset が進む
	hub.stepsByConv["c1"][2] = `{"status":"CORTEX_STEP_STATUS_DONE"}`
	hub.stepsByConv["c1"][3] = `{"status":"CORTEX_STEP_STATUS_DONE"}`
	w.PollOnce(context.Background())
	w.PollOnce(context.Background())
	if hub.lastOffsets["c1"] != 4 {
		t.Fatalf("final stepOffset = %d, want 4", hub.lastOffsets["c1"])
	}
}

func TestIdleClearsPendingAsking(t *testing.T) {
	hub := newFakeHub("secret-tok")
	srv := httptest.NewServer(hub.handler())
	defer srv.Close()

	var events []string
	w := New(Config{
		Address: strings.TrimPrefix(srv.URL, "http://"),
		Token:   "secret-tok",
		Client:  srv.Client(),
		OnAsked: func(session, tool string) {
			events = append(events, "asked:"+session+":"+tool)
		},
		OnAnswered: func(session, tool string) {
			events = append(events, "answered:"+session+":"+tool)
		},
	})
	w.SetSessions([]string{"c1"})
	hub.convBody["c1"] = `{"state":{"runState":"RUN_STATE_RUNNING"}}`
	hub.stepsByConv["c1"] = []string{
		`{"status":"CORTEX_STEP_STATUS_WAITING","requestedInteraction":{"permission":{}}}`,
	}
	w.PollOnce(context.Background())
	// 会話が直接 IDLE になった（中断など）
	hub.convBody["c1"] = `{"state":{"runState":"RUN_STATE_IDLE"}}`
	w.PollOnce(context.Background())
	if !slices.Equal(events, []string{"asked:c1:step:0", "answered:c1:step:0"}) {
		t.Fatalf("events = %v", events)
	}
}

func TestHubErrorBackoffRecoveryAndNoTokenLeak(t *testing.T) {
	const secret = "super-secret-csrf-token-xyz"
	hub := newFakeHub("other-token")
	srv := httptest.NewServer(hub.handler())
	defer srv.Close()

	now := time.Date(2026, 12, 23, 6, 0, 0, 0, time.UTC)
	var events []string
	var hubErrs []HubError
	recovered := 0
	w := New(Config{
		Address:    strings.TrimPrefix(srv.URL, "http://"),
		Token:      secret,
		HubVersion: "hub-2.43.0",
		Interval:   2 * time.Second,
		MaxBackoff: 10 * time.Second,
		Client:     srv.Client(),
		Now:        func() time.Time { return now },
		OnAsked:    func(session, tool string) { events = append(events, "asked:"+session+":"+tool) },
		OnAnswered: func(session, tool string) { events = append(events, "answered:"+session+":"+tool) },
		OnHubError: func(e HubError) { hubErrs = append(hubErrs, e) },
		OnHubRecovered: func() {
			recovered++
		},
	})
	w.SetSessions([]string{"c1"})

	// 最初に正常に WAITING を検出
	hub.token = secret
	hub.convBody["c1"] = `{"state":{"runState":"RUN_STATE_RUNNING"}}`
	hub.stepsByConv["c1"] = []string{
		`{"status":"CORTEX_STEP_STATUS_WAITING","metadata":{"toolCall":{"id":"call_1"}},"requestedInteraction":{"permission":{}}}`,
	}
	w.PollOnce(context.Background())

	// 認証エラー（401）→ 立っていた印を下ろし、OnHubError を 1 回だけ呼ぶ
	hub.token = "changed-token"
	w.PollOnce(context.Background())
	if !slices.Equal(events, []string{"asked:c1:call_1", "answered:c1:"}) {
		t.Fatalf("events on 401 = %v", events)
	}
	if len(hubErrs) != 1 || hubErrs[0].Kind != "status-401" || strings.Contains(hubErrs[0].String(), secret) {
		t.Fatalf("hubErrs = %+v", hubErrs)
	}

	// バックオフ中（1 秒後）は通信しない
	callsBefore := hub.convCalls
	now = now.Add(1 * time.Second)
	w.PollOnce(context.Background())
	if hub.convCalls != callsBefore {
		t.Fatalf("expected backoff skip, calls=%d -> %d", callsBefore, hub.convCalls)
	}

	// 2 秒後に再試行し、同じ 401 なら OnHubError は重ねて呼ばれない
	now = now.Add(2 * time.Second)
	w.PollOnce(context.Background())
	if len(hubErrs) != 1 {
		t.Fatalf("expected deduplicated hubErr, got %+v", hubErrs)
	}

	// 回復したら OnHubRecovered が呼ばれ、再び WAITING を検出する
	hub.token = secret
	now = now.Add(10 * time.Second)
	w.PollOnce(context.Background())
	if recovered != 1 {
		t.Fatalf("recovered = %d, want 1", recovered)
	}
	if !slices.Equal(events, []string{"asked:c1:call_1", "answered:c1:", "asked:c1:call_1"}) {
		t.Fatalf("events after recovery = %v", events)
	}
}

func TestSessionNotFoundIsolatedFromOtherSessions(t *testing.T) {
	hub := newFakeHub("tok")
	srv := httptest.NewServer(hub.handler())
	defer srv.Close()

	now := time.Date(2026, 12, 23, 6, 0, 0, 0, time.UTC)
	var asked []string
	hubErrCount := 0
	w := New(Config{
		Address:    strings.TrimPrefix(srv.URL, "http://"),
		Token:      "tok",
		Interval:   2 * time.Second,
		Client:     srv.Client(),
		Now:        func() time.Time { return now },
		OnAsked:    func(session, tool string) { asked = append(asked, session+":"+tool) },
		OnHubError: func(HubError) { hubErrCount++ },
	})
	w.SetSessions([]string{"missing", "ok"})
	hub.convStatus["missing"] = http.StatusNotFound
	hub.convBody["missing"] = `{"code":"not_found"}`
	hub.convBody["ok"] = `{"state":{"runState":"RUN_STATE_RUNNING"}}`
	hub.stepsByConv["ok"] = []string{
		`{"status":"CORTEX_STEP_STATUS_WAITING","metadata":{"toolCall":{"id":"call_ok"}},"requestedInteraction":{"permission":{}}}`,
	}
	w.PollOnce(context.Background())
	if hubErrCount != 0 {
		t.Fatalf("session 404 should not trigger OnHubError, got %d", hubErrCount)
	}
	if !slices.Equal(asked, []string{"ok:call_ok"}) {
		t.Fatalf("asked = %v, want [ok:call_ok]", asked)
	}
}

func TestUnexpectedRunStateTreatedAsHubError(t *testing.T) {
	hub := newFakeHub("tok")
	srv := httptest.NewServer(hub.handler())
	defer srv.Close()

	var hubErrs []HubError
	w := New(Config{
		Address:    strings.TrimPrefix(srv.URL, "http://"),
		Token:      "tok",
		Client:     srv.Client(),
		OnHubError: func(e HubError) { hubErrs = append(hubErrs, e) },
	})
	w.SetSessions([]string{"c1"})
	hub.convBody["c1"] = `{"state":{"runState":"RUN_STATE_NEW_UNKNOWN"}}`
	w.PollOnce(context.Background())
	if hub.stepsCalls != 0 {
		t.Fatalf("unexpected runState should not call GetCascadeTrajectorySteps")
	}
	if len(hubErrs) != 1 || hubErrs[0].Kind != "unexpected-state" {
		t.Fatalf("hubErrs = %+v", hubErrs)
	}
}

func TestRefusesNonLoopbackAddress(t *testing.T) {
	var hubErrs []HubError
	w := New(Config{
		Address:    "example.com:443",
		Token:      "never-send-me",
		OnHubError: func(e HubError) { hubErrs = append(hubErrs, e) },
	})
	w.SetSessions([]string{"c1"})
	w.PollOnce(context.Background())
	if len(hubErrs) != 1 || hubErrs[0].Kind != "non-loopback" {
		t.Fatalf("hubErrs = %+v", hubErrs)
	}
	if strings.Contains(hubErrs[0].String(), "never-send-me") {
		t.Fatalf("token leaked: %s", hubErrs[0].String())
	}
}
