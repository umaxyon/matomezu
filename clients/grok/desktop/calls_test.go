package desktop

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestCallMarks(t *testing.T) {
	marks := CallMarks{Dir: t.TempDir()}
	in := ReadInput([]byte(`{"conversation_id":"C","tool_name":"MCP:view","tool_input":{"matomezu_call":{"sessionId":"other"}}}`))
	added := func(m CallMarks, parent string) json.RawMessage {
		t.Helper()
		var got struct {
			Input map[string]json.RawMessage `json:"updated_input"`
		}
		if err := json.Unmarshal(AddCall(in, parent, m), &got); err != nil {
			t.Fatal(err)
		}
		return got.Input[CallArg]
	}
	for parent, want := range map[string]string{"": `{"sessionId":"C"}`, "P": `{"own":"C","sessionId":"P"}`} {
		call := added(marks, parent)
		if got := string(marks.Take(call)); got != want {
			t.Errorf("first = %s, want %s", got, want)
		}
		if got := string(marks.Take(call)); got != `{}` {
			t.Errorf("used again = %s", got)
		}
	}
	if got := string(marks.Take(added(CallMarks{Dir: filepath.Join(marks.Dir, "missing")}, ""))); got != `{}` {
		t.Errorf("not kept = %s", got)
	}
	for _, call := range []string{`{}`, `"C"`, `{"sessionId":"C"}`, `{"sessionId":"C","mark":1}`, `{"sessionId":"C","mark":"../C"}`, `{"sessionId":"C","mark":"00112233445566778899aabbccddeeff"}`} {
		if got := string(marks.Take(json.RawMessage(call))); got != `{}` {
			t.Errorf("%s = %s", call, got)
		}
	}
}
