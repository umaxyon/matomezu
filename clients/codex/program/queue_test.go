package program

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// fakeQueue は、キューを持つ偽の app-server。looks 回見られたら、会話が先頭の文を拾う（負なら拾わない）
type fakeQueue struct {
	items   []queuedSubmission
	looks   int
	old     bool // キューの無い Codex
	racing  bool // 取り下げる直前に拾う
	calls   []string
	deleted []string
}

func queuedText(id, text string) queuedSubmission {
	var q queuedSubmission
	b, _ := json.Marshal(map[string]any{"id": id, "input": []map[string]any{{"type": "text", "text": text, "text_elements": []any{}}}})
	_ = json.Unmarshal(b, &q)
	return q
}

func (f *fakeQueue) call(method string, params any) (json.RawMessage, error) {
	f.calls = append(f.calls, method)
	if f.old {
		return nil, errors.New("unknown method")
	}
	p := params.(map[string]any)
	switch method {
	case "thread/queue/add":
		input := p["input"].([]map[string]any)
		f.items = append(f.items, queuedText("new", input[0]["text"].(string)))
		return json.Marshal(map[string]any{"queuedSubmission": f.items[len(f.items)-1]})
	case "thread/queue/list":
		if f.looks == 0 && len(f.items) > 0 {
			f.items = f.items[1:]
		}
		f.looks--
		// 1 件ずつのページで答える
		at := 0
		if c, ok := p["cursor"].(string); ok {
			at = len(c)
		}
		page := map[string]any{"data": []any{}, "nextCursor": nil}
		if at < len(f.items) {
			page["data"] = f.items[at : at+1]
		}
		if at+1 < len(f.items) {
			page["nextCursor"] = "xxxxxxxx"[:at+1]
		}
		return json.Marshal(page)
	case "thread/queue/delete":
		id := p["queuedSubmissionId"].(string)
		if f.racing {
			f.items = nil
		}
		at := slices.IndexFunc(f.items, func(q queuedSubmission) bool { return q.ID == id })
		if at >= 0 {
			f.items = slices.Delete(f.items, at, at+1)
			f.deleted = append(f.deleted, id)
		}
		return json.Marshal(map[string]bool{"deleted": at >= 0})
	}
	return nil, errors.New(method)
}

// キューの決まり文が拾われたら Woken、拾われなければ取り下げて Absent、キューが無ければ Absent。前の決まり文が残っていれば、新しく積まない
func TestWakeByQueue(t *testing.T) {
	const text = "wake up"
	for _, c := range []struct {
		name    string
		queue   fakeQueue
		want    agentio.Result
		added   bool
		deleted []string
	}{
		{"taken", fakeQueue{looks: 3}, agentio.Woken, true, nil},
		{"not taken", fakeQueue{looks: -1}, agentio.Absent, true, []string{"new"}},
		{"taken while it is withdrawn", fakeQueue{looks: -1, racing: true}, agentio.Woken, true, nil},
		{"left from before", fakeQueue{looks: -1, items: []queuedSubmission{queuedText("user", "hi"), queuedText("left", text)}}, agentio.Absent, false, []string{"left"}},
		{"no queue in an old Codex", fakeQueue{old: true}, agentio.Absent, false, nil},
	} {
		q := c.queue
		got, _ := wakeByQueue(q.call, "T1", text, time.Now().Add(30*time.Millisecond), time.Millisecond)
		if got != c.want || slices.Contains(q.calls, "thread/queue/add") != c.added || !slices.Equal(q.deleted, c.deleted) {
			t.Errorf("%s: %s, calls %v, deleted %v", c.name, got, q.calls, q.deleted)
		}
	}
}

// 作業中の会話には積まずに Failed、記録の無い会話は Absent（どちらも app-server を立てない）
func TestWakeByQueueLooksAtTheRecordFirst(t *testing.T) {
	const thread = "01a2a1e0-2d46-7b90-b90b-cecd665be41f"
	home := t.TempDir()
	dir := filepath.Join(home, "sessions", "2026", "12", "23")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "rollout-2026-12-23T00-00-00-"+thread+".jsonl"), []byte(`{"type":"event_msg","payload":{"type":"task_started"}}`+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	none := filepath.Join(home, "no-codex")
	if got, err := WakeByQueue(t.Context(), none, home, thread, "x", os.Stderr); got != agentio.Failed || err == nil {
		t.Errorf("working: %s, %v", got, err)
	}
	// 途中で落ちた会話（作業中のまま動かない記録）には積んでみる。立てられなくても、作業中の記録なので Absent にしない
	// 流す間に壁時計が戻っても古いままになるよう、2 倍前にする
	old := time.Now().Add(-2 * turnStaleAfter)
	if err := os.Chtimes(filepath.Join(dir, "rollout-2026-12-23T00-00-00-"+thread+".jsonl"), old, old); err != nil {
		t.Fatal(err)
	}
	if got, err := WakeByQueue(t.Context(), none, home, thread, "x", os.Stderr); got != agentio.Failed || err == nil || err.Error() == "the conversation is working" {
		t.Errorf("stale: %s, %v", got, err)
	}
	if got, err := WakeByQueue(t.Context(), none, home, "01a2a1e0-0000-7b90-b90b-cecd665be41f", "x", os.Stderr); got != agentio.Absent || err == nil {
		t.Errorf("no record: %s, %v", got, err)
	}
}

// 一番新しいターンの始まりのあとに、終わりか割り込みが無いときだけ作業中
func TestTurnRunning(t *testing.T) {
	line := func(kind string) string { return `{"type":"event_msg","payload":{"type":"` + kind + `"}}` + "\n" }
	other := `{"type":"response_item","payload":{"type":"message"}}` + "\n"
	for _, c := range []struct {
		name, record string
		want         bool
	}{
		{"started", line("task_started") + other, true},
		{"ended", line("task_started") + other + line("task_complete"), false},
		{"interrupted", line("task_started") + line("turn_aborted") + other, false},
		{"started again", line("task_started") + line("task_complete") + line("task_started"), true},
		{"no turn", other, false},
	} {
		path := filepath.Join(t.TempDir(), "r.jsonl")
		if err := os.WriteFile(path, []byte(c.record), 0o600); err != nil {
			t.Fatal(err)
		}
		if got := turnRunning(path); got != c.want {
			t.Errorf("%s: %v", c.name, got)
		}
	}
}
