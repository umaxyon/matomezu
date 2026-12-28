package agenthook

import (
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 常駐に訊いた知らせを会話の記録で確かめ、渡った物と渡っていない物に分けて答える。確かめる物が無ければ答えない
func TestCheckRepliesSortsTheNotices(t *testing.T) {
	answer := `{"since":"2026-12-15T10:00:00Z","notices":[{"id":"1","text":"a"},{"id":"2","text":"b"}]}`
	sent := ""
	run := func(hook Input) {
		sent = ""
		ports := Ports{API: func(path string) API {
			if path == aiwire.RepliedNoticesPath {
				return func([]byte) ([]byte, error) { return []byte(answer), nil }
			}
			return func(body []byte) ([]byte, error) { sent = string(body); return nil, nil }
		}}
		ports.CheckReplies(hook, func(transcript string, since time.Time, texts []string) []bool {
			if transcript != "T" || since.IsZero() {
				t.Fatalf("read %q since %v", transcript, since)
			}
			return []bool{texts[0] == "b", texts[1] == "b"}
		})
	}
	run(Input{SessionID: "S", TranscriptPath: "T"})
	if sent != `{"sessionId":"S","heard":["2"],"unheard":["1"]}` {
		t.Fatalf("sent = %s", sent)
	}
	run(Input{SessionID: "S"})
	if sent != "" {
		t.Fatalf("sent without a record: %s", sent)
	}
	answer = `{"notices":[]}`
	run(Input{SessionID: "S", TranscriptPath: "T"})
	if sent != "" {
		t.Fatalf("sent with nothing to check: %s", sent)
	}
}
