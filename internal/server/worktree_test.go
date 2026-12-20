package server

import (
	"github.com/umaxyon/matomezu/internal/aiwire"
	"strings"
	"testing"
	"time"
)

// worktree 重複通知は、ほかの参加者の居る worktree を編集したときにだけ、編集した AI には答えで、居る AI には次の呼び出しの返事で、組ごとに 1 度だけ届く
func TestWorktreeNudgeIsToldOncePerPairWhenEditingWhereAnotherIs(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, a)
	noticeOf(t, s.URL, b)
	lines := func(id string) string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return strings.Join(hub.takeCallLines(id), "\n")
	}
	lines(a)
	lines(b)
	edit := func(at, to string) string {
		t.Helper()
		got, err := hub.HeardWorktreeEdit("SA", aiProgram{}, &aiwire.Worktree{Local: at}, aiwire.Worktree{Local: to}, time.Now())
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	if got := edit("A", "W"); got != "" {
		t.Fatalf("told while nobody is in the worktree: %s", got)
	}
	if err := hub.HeardWorktreeAt("SB", aiProgram{}, aiwire.Worktree{Local: "W"}); err != nil {
		t.Fatal(err)
	}
	// 居る所が同じなだけ（a は自分の居る A を編集する）では知らせない
	if err := hub.HeardWorktreeAt("SB", aiProgram{}, aiwire.Worktree{Local: "A"}); err != nil {
		t.Fatal(err)
	}
	if got := edit("A", "A"); !strings.Contains(got, "workroom すずめ is working too") {
		t.Fatalf("the AI that edited where another is was not told: %q", got)
	}
	if got := lines(b); !strings.Contains(got, "workroom ひよこ started editing files") {
		t.Fatalf("the AI in the worktree was not told: %q", got)
	}
	if got := edit("A", "A"); got != "" {
		t.Fatalf("told twice for the same pair: %s", got)
	}
	// 相手が編集しても、同じ組には知らせ直さない
	got, err := hub.HeardWorktreeEdit("SB", aiProgram{}, nil, aiwire.Worktree{Local: "A"}, time.Now())
	if err != nil || got != "" {
		t.Fatalf("told again when the other edited: %q %v", got, err)
	}
	if got := lines(a); strings.Contains(got, "started editing") {
		t.Fatalf("told the pair again: %s", got)
	}
}

// 環境（プロセス id の範囲の印）が違う参加者どうしは、環境をまたぐ値でだけ比べる
func TestSameWorktreeComparesCrossValuesAcrossSpaces(t *testing.T) {
	a := aiwire.Worktree{Local: "L1", Cross: "C"}
	if !sameWorktree(a, "s", aiwire.Worktree{Local: "L1"}, "s") {
		t.Fatal("same space, same local: not the same")
	}
	if sameWorktree(a, "s", aiwire.Worktree{Local: "L1"}, "t") {
		t.Fatal("other space, same local only: the same")
	}
	if !sameWorktree(a, "s", aiwire.Worktree{Local: "L2", Cross: "C"}, "t") {
		t.Fatal("other space, same cross: not the same")
	}
	if sameWorktree(aiwire.Worktree{Local: "L"}, "s", aiwire.Worktree{Local: "M"}, "t") {
		t.Fatal("no cross values: the same")
	}
}
