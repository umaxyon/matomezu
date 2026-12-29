package mcp

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestPanelSeparatesToolsAndReplies(t *testing.T) {
	api := &fakeAPI{answers: []string{`{"state":"open","ticket":"only-in-meta","body":"secret"}`, `{"state":"already"}`, `{"state":"ready","body":"screen-data"}`}}
	c := &conn{panel: &PanelOptions{FromModel: func(m map[string]json.RawMessage) bool { return m["turn"] != nil }}, meta: Meta{Own: "/threadId"}, api: api}
	call := func(params string, wantOK bool) string {
		t.Helper()
		got, fail := handle(request{Method: "tools/call", Params: json.RawMessage(params)}, c)
		if (fail == nil) != wantOK {
			t.Fatalf("expected success %v: %v", wantOK, fail)
		}
		b, _ := json.Marshal(got)
		return string(b)
	}
	const show = `{"name":"show_matomezu","_meta":{"threadId":"a","turn":{"model":"test"}}}`
	const send = `{"name":"panel_exchange","arguments":{"step":"sync"},"_meta":{"threadId":"a"}}`
	call(`{"name":"show_matomezu"}`, false)
	call(strings.Replace(show, "show_matomezu", "panel_exchange", 1), false)
	call(strings.Replace(send, `"sync"`, `"show"`, 1), false)
	call(strings.Replace(send, `"threadId"`, `"sessionId":"other","threadId"`, 1), false)
	if len(api.posts) != 0 {
		t.Fatal("invalid call reached server")
	}
	opened := call(show, true)
	if !strings.Contains(opened, "only-in-meta") || strings.Contains(opened, "secret") {
		t.Fatal(opened)
	}
	if again := call(show, true); strings.Contains(again, "resourceUri") {
		t.Fatal(again)
	}
	var result struct {
		Content json.RawMessage
		Meta    json.RawMessage `json:"_meta"`
	}
	if json.Unmarshal([]byte(call(send, true)), &result) != nil || strings.Contains(string(result.Content), "screen-data") || !strings.Contains(string(result.Meta), "screen-data") {
		t.Fatal("screen data must be in metadata only")
	}
}
