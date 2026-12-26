package aiwire

import (
	"encoding/json"
	"reflect"
	"testing"
)

// 古い部品とも通信できるよう、項目の省略と空の値を区別する。JSON のキーの順序は問わない。
func TestHookMessages(t *testing.T) {
	empty := ""
	no := false
	session := TalkedSession{TalkedCandidates: TalkedCandidates{SessionID: "s"}, Host: "h"}
	for _, c := range []struct {
		name    string
		message any
		want    string
	}{
		{"turn", TalkedRequest{TalkedSession: session}, `{"sessionId":"s","host":"h","hostSpace":"","woken":false,"prompt":""}`},
		{"updated", TalkedRequest{TalkedSession: session, RefreshModes: []string{"compact"}, Refreshable: &no, PendingUpdate: "reload", Installed: &empty}, `{"sessionId":"s","host":"h","hostSpace":"","woken":false,"prompt":"","refreshModes":["compact"],"refreshable":false,"pendingUpdate":"reload","installed":""}`},
		{"moved", TalkedCandidates{SessionID: "s", Candidates: []string{"c"}, Moved: true}, `{"sessionId":"s","candidates":["c"],"moved":true}`},
		{"unknown", ContextReport{SessionID: "s", ContextUse: json.RawMessage(`"unknown"`), Effort: &empty}, `{"sessionId":"s","host":"","hostSpace":"","contextUse":"unknown","effort":""}`},
		{"no usage", ContextReport{SessionID: "s", Event: "permission-asked"}, `{"sessionId":"s","host":"","hostSpace":"","event":"permission-asked"}`},
		{"offscreen", Offscreen{Host: "h", Sessions: []string{}}, `{"host":"h","hostSpace":"","sessions":[]}`},
		{"compacted", CompactedRequest{SessionID: "s"}, `{"sessionId":"s","joinedMax":0}`},
		{"no notice", WorktreeNotice{}, `{}`},
	} {
		t.Run(c.name, func(t *testing.T) {
			b, err := json.Marshal(c.message)
			if err != nil {
				t.Fatal(err)
			}
			var got, want map[string]any
			if json.Unmarshal(b, &got) != nil || json.Unmarshal([]byte(c.want), &want) != nil || !reflect.DeepEqual(got, want) {
				t.Errorf("got %s, want %s", b, c.want)
			}
		})
	}
}

// refreshModes を送らないフックからも、refreshable だけでクリアの申告を受け取れる。
func TestTalkedFromOlderHook(t *testing.T) {
	var req TalkedRequest
	if err := json.Unmarshal([]byte(`{"sessionId":"s","host":"h","refreshable":true,"joinedMax":90}`), &req); err != nil {
		t.Fatal(err)
	}
	if req.SessionID != "s" || req.Host != "h" || req.JoinedMax != 90 || req.Refreshable == nil || !*req.Refreshable || len(req.RefreshModes) != 0 || req.Installed != nil {
		t.Fatalf("got %+v", req)
	}
}
