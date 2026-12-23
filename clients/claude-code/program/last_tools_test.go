package program

import (
	"slices"
	"strings"
	"testing"
)

// 最後にツールを使った返答の呼び出しだけを読む: 並んだ呼び出しは行が分かれても全部。あとの文だけの返答と、サブエージェントの行は飛ばす
func TestLastToolsReadsTheLastMessageThatUsedTools(t *testing.T) {
	const (
		old    = `{"type":"assistant","isSidechain":false,"message":{"id":"m1","content":[{"type":"tool_use","id":"t1"}]}}`
		first  = `{"type":"assistant","isSidechain":false,"message":{"id":"m2","content":[{"type":"tool_use","id":"t2"}]}}`
		second = `{"type":"assistant","isSidechain":false,"message":{"id":"m2","content":[{"type":"tool_use","id":"t3"}]}}`
		result = `{"type":"user","isSidechain":false,"message":{"content":[{"type":"tool_result","tool_use_id":"t2","is_error":true}]}}`
		side   = `{"type":"assistant","isSidechain":true,"message":{"id":"m9","content":[{"type":"tool_use","id":"t9"}]}}`
		text   = `{"type":"assistant","isSidechain":false,"message":{"id":"m3","content":[{"type":"text","text":"stopped"}]}}`
	)
	path := writeTranscript(t, strings.Join([]string{old, first, second, result, side, text, userLine}, "\n")+"\n")
	got := LastTools(path)
	slices.Sort(got)
	if !slices.Equal(got, []string{"t2", "t3"}) {
		t.Fatalf("last tools = %v", got)
	}
	if got := LastTools(writeTranscript(t, text+"\n")); len(got) != 0 {
		t.Fatalf("a conversation without tools gave %v", got)
	}
}
