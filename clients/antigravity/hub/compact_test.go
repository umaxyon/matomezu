package hub

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

const (
	idleBody    = `{"state":{"runState":"RUN_STATE_IDLE"}}`
	runningBody = `{"state":{"runState":"RUN_STATE_RUNNING"}}`

	textStep       = `{"type":"CORTEX_STEP_TYPE_USER_INPUT","status":"CORTEX_STEP_STATUS_DONE","userInput":{"items":[{"text":"/compact"}]}}`
	compactStep    = `{"type":"CORTEX_STEP_TYPE_USER_INPUT","status":"CORTEX_STEP_STATUS_DONE","userInput":{"items":[{"item":{"slashCommand":{"info":{"name":"compact","type":"SLASH_COMMAND_TYPE_SYSTEM"}}}}]}}`
	checkpointStep = `{"type":"CORTEX_STEP_TYPE_CHECKPOINT","status":"CORTEX_STEP_STATUS_DONE"}`
)

// 会話のコンパクトを頼むと、画面と同じスラッシュコマンドの項目で送り、そのあとに付いた CHECKPOINT だけを済んだ印と見る
func TestCompactWaitsForItsCheckpoint(t *testing.T) {
	cases := []struct {
		name  string
		steps func(f *fakeHub, read int)
		waits CompactWaits
		kind  string // 空なら済む
	}{
		{"done after a moment of idleness", func(f *fakeHub, read int) {
			if read == 3 {
				f.stepsByConv["c1"] = append(f.stepsByConv["c1"], compactStep, checkpointStep)
			}
		}, CompactWaits{Interval: time.Millisecond, Grace: time.Minute, Most: time.Minute}, ""},
		{"a running turn is not counted", func(f *fakeHub, read int) {
			f.convBody["c1"] = runningBody
			switch read {
			case 1: // 前のターンの途中の自動の CHECKPOINT は、頼んだ物ではない
				f.stepsByConv["c1"] = append(f.stepsByConv["c1"], checkpointStep)
			case 40:
				f.stepsByConv["c1"] = append(f.stepsByConv["c1"], compactStep, checkpointStep)
			}
		}, CompactWaits{Interval: time.Millisecond, Grace: 5 * time.Millisecond, Most: 5 * time.Millisecond}, ""},
		{"stops without a checkpoint", func(f *fakeHub, read int) {
			if read == 1 {
				f.stepsByConv["c1"] = append(f.stepsByConv["c1"], compactStep)
			}
		}, CompactWaits{Interval: time.Millisecond, Grace: 5 * time.Millisecond, Most: time.Minute}, "no-checkpoint"},
		{"never starts", func(*fakeHub, int) {}, CompactWaits{Interval: time.Millisecond, Grace: 5 * time.Millisecond, Most: time.Minute}, "no-checkpoint"},
		{"runs too long", func(f *fakeHub, read int) {
			f.convBody["c1"] = runningBody
			if read == 1 {
				f.stepsByConv["c1"] = append(f.stepsByConv["c1"], compactStep)
			}
		}, CompactWaits{Interval: time.Millisecond, Grace: time.Minute, Most: 5 * time.Millisecond}, "timeout"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := newFakeHub("tok")
			f.convBody["c1"] = idleBody
			f.stepsByConv["c1"] = []string{textStep, compactStep, checkpointStep}
			f.onSteps = func(read int) { c.steps(f, read) }
			srv := httptest.NewServer(f.handler())
			defer srv.Close()
			client := Client{Address: strings.TrimPrefix(srv.URL, "http://"), Token: "tok"}
			err := client.Compact(t.Context(), "c1", c.waits)
			if kind := kindOf(err); kind != c.kind {
				t.Fatalf("kind = %q (%v), want %q", kind, err, c.kind)
			}
			f.mu.Lock()
			defer f.mu.Unlock()
			if len(f.sentReqs) != 1 || f.lastOffsets["c1"] != 3 {
				t.Fatalf("sent %d, offset %d", len(f.sentReqs), f.lastOffsets["c1"])
			}
			raw, _ := json.Marshal(f.sentReqs[0])
			if want := `{"cascadeId":"c1","items":[{"item":{"slashCommand":{"argumentValues":{},"info":{"name":"compact","type":"SLASH_COMMAND_TYPE_SYSTEM"}}}}]}`; string(raw) != want {
				t.Fatalf("sent %s", raw)
			}
		})
	}
}

// 待つ間に ctx が切れたら、失敗でなく canceled と答える
func TestCompactCanceled(t *testing.T) {
	f := newFakeHub("tok")
	f.convBody["c1"] = runningBody
	ctx, cancel := context.WithCancel(t.Context())
	f.onSteps = func(read int) {
		if read == 2 {
			cancel()
		}
	}
	srv := httptest.NewServer(f.handler())
	defer srv.Close()
	client := Client{Address: strings.TrimPrefix(srv.URL, "http://"), Token: "tok"}
	if err := client.Compact(ctx, "c1", CompactWaits{Interval: time.Millisecond, Grace: time.Minute, Most: time.Minute}); kindOf(err) != KindCanceled {
		t.Fatalf("err = %v", err)
	}
}

func TestCanCompact(t *testing.T) {
	for version, want := range map[string]bool{"hub-2.43.0": true, "2.24.0": true, "hub-3.0.1": true, "hub-2.23.9": false, "hub-1.99.0": false, "": false, "dev": false, "hub-x.y": false} {
		if got := CanCompact(version); got != want {
			t.Errorf("CanCompact(%q) = %v", version, got)
		}
	}
}

func kindOf(err *HubError) string {
	if err == nil {
		return ""
	}
	return err.Kind
}
