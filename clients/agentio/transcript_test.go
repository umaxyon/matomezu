package agentio

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeTranscript(t *testing.T, text string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "s.jsonl")
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

// lastWith は、後ろから見て最初に word を含む行（見つからなければ空と偽）
func lastWith(path, word string) (string, bool) {
	var got string
	found := ScanBackward(path, func(line []byte) bool {
		if strings.Contains(string(line), word) {
			got = string(line)
			return true
		}
		return false
	})
	return got, found
}

// 後ろから読んで最初に止まった行を返す。書きかけの最後の行は読まない。記録が無ければ止まらない
func TestScanBackward(t *testing.T) {
	if got, ok := lastWith(writeTranscript(t, "a1\nb\na2\nc\n"), "a"); !ok || got != "a2" {
		t.Errorf("last: %q %v", got, ok)
	}
	if got, ok := lastWith(writeTranscript(t, "a1\nb\na2"), "a"); !ok || got != "a1" {
		t.Errorf("unfinished last line: %q %v", got, ok)
	}
	if _, ok := lastWith(filepath.Join(t.TempDir(), "none.jsonl"), "a"); ok {
		t.Error("a missing transcript should not be read")
	}
	if _, ok := lastWith("", "a"); ok {
		t.Error("no path should not be read")
	}
}

// 塊の大きさより長い行も、塊をまたいで 1 行として読む。読む合計の上限までに止まらなければ読めない
func TestScanBackwardAcrossChunks(t *testing.T) {
	long := "x" + strings.Repeat("-", transcriptChunk*2)
	if got, ok := lastWith(writeTranscript(t, "a1\n"+long+"\nb\n"), "a"); !ok || got != "a1" {
		t.Errorf("across chunks: %q %v", got, ok)
	}
	bigA := "a" + strings.Repeat("-", transcriptChunk+100)
	if got, ok := lastWith(writeTranscript(t, "b\n"+bigA+"\n"), "a"); !ok || got != bigA {
		t.Errorf("long line: %d %v", len(got), ok)
	}
	filler := strings.Repeat("b\n", transcriptScan/2+1)
	if _, ok := lastWith(writeTranscript(t, "a1\n"+filler), "a"); ok {
		t.Error("a line beyond the scan limit should not be read")
	}
}
