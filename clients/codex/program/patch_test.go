package program

import (
	"encoding/json"
	"reflect"
	"testing"
)

// PatchPaths は、パッチの足す・直す・消す・移す行のパスを読み、ほかの行と読めない入力からは何も読まない
func TestPatchPathsReadsTheFilesAPatchEdits(t *testing.T) {
	patch := "*** Begin Patch\r\n*** Add File: web/a.ts\r\n+x\n*** Update File: /abs/b.go\n*** Move to: c.go\n@@\n-*** Add File: not/this\n*** Delete File: d.md\n*** End Patch"
	input, _ := json.Marshal(map[string]string{"command": patch})
	want := []string{"web/a.ts", "/abs/b.go", "c.go", "d.md"}
	if got := PatchPaths(input); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
	if got := PatchPaths(json.RawMessage(`"not an object"`)); got != nil {
		t.Fatalf("unreadable input: %q", got)
	}
}
