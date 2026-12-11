package server

import (
	"slices"
	"testing"
)

// 常駐が参加の要求のアクションに渡す引数の名前は、core の JOIN_ARG_NAMES の物だけ（ホストのエンジンが答える）
func TestJoinArgsAreCoreNames(t *testing.T) {
	t.Parallel()
	names, err := testEngine(t).JoinArgNamesForTest()
	if err != nil {
		t.Fatal(err)
	}
	full := JoinRequest{AI: "a", Model: "m", Env: "e", Link: "l", SessionName: "s", AiUi: "u"}
	for name := range full.requestArgs("w", "n") {
		if !slices.Contains(names.Join, name) {
			t.Fatalf("the host passes %q, not in core's join args %v", name, names.Join)
		}
	}
}
