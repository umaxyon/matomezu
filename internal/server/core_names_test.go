package server

import (
	"slices"
	"testing"
)

// 常駐が core と同じ値を持つ名前（作業机を指す名前・鳥レンジ表示対象の種類の言葉・参加の要求のアクションに渡す引数の名前）は、ホストのエンジンが答える core の値と同じ
func TestCoreNamesMatchTheEngine(t *testing.T) {
	t.Parallel()
	names, err := testEngine(t).CoreNamesForTest()
	if err != nil {
		t.Fatal(err)
	}
	if names.MyWorkdesk != myWorkdeskFolder {
		t.Fatalf("myWorkdesk: core %q, host %q", names.MyWorkdesk, myWorkdeskFolder)
	}
	shown := []string{shownBook, shownPage, shownBinder, shownFolder, shownItem, shownMessage}
	if !sameSet(names.ShownKinds, shown) {
		t.Fatalf("shown kinds: core %v, host %v", names.ShownKinds, shown)
	}
	full := JoinRequest{AI: "a", Model: "m", Env: "e", Link: "l", SessionName: "s", AiUi: "u"}
	for name := range full.requestArgs("w", "n") {
		if !slices.Contains(names.JoinArgs, name) {
			t.Fatalf("the host passes %q, not in core's join args %v", name, names.JoinArgs)
		}
	}
}

// 同じ言葉を過不足なく持つか（並びは問わない）
func sameSet(a, b []string) bool {
	a, b = slices.Sorted(slices.Values(a)), slices.Sorted(slices.Values(b))
	return slices.Equal(a, b)
}
