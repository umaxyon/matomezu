package main

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
)

// testRefreshRunner は、常駐への知らせを told に集める runner
func testRefreshRunner(result refreshResult) (r *refreshRunner, told *[]string) {
	told = &[]string{}
	r = newRefreshRunner(func(context.Context, aiwire.WatchRefresh) refreshResult { return result }, func(string) {})
	r.ack = func(_ *home.Server, session, mode, result string) { *told = append(*told, session+":"+mode+":"+result) }
	r.compacted = func(_ *home.Server, session string) { *told = append(*told, session+":compacted") }
	return r, told
}

// 同じ会話の頼みをしている間に届いた頼みは、始めずに失敗と知らせる
func TestRefreshRunnerBusy(t *testing.T) {
	r, _ := testRefreshRunner(refreshDone)
	told, end := make(chan string, 1), make(chan struct{})
	defer close(end)
	r.do = func(context.Context, aiwire.WatchRefresh) refreshResult { <-end; return refreshUnknown }
	r.ack = func(_ *home.Server, session, mode, result string) { told <- session + ":" + mode + ":" + result }
	for range 2 {
		r.handle(t.Context(), nil, aiwire.WatchRefresh{Session: "c1", Mode: aiwire.RefreshClear, Text: "x"})
	}
	if got := <-told; !r.busy() || got != "c1:clear:failed" {
		t.Fatalf("told = %v", got)
	}
}

// 結果を知らせている間に届いた同じ会話の頼みは、始める（結果を受けた常駐が、すぐ流し直すことがある）
func TestRefreshRunnerTakesTheNextWhileTelling(t *testing.T) {
	r, _ := testRefreshRunner(refreshDone)
	req := aiwire.WatchRefresh{Session: "c1", Mode: aiwire.RefreshClear, Text: "x"}
	results := make(chan refreshResult, 2)
	results <- refreshOvertaken
	results <- refreshDone
	started, told := make(chan struct{}, 2), make(chan string, 2)
	r.do = func(context.Context, aiwire.WatchRefresh) refreshResult {
		started <- struct{}{}
		return <-results
	}
	r.ack = func(s *home.Server, _, _, result string) {
		told <- result
		if result == aiwire.RefreshOvertaken {
			r.handle(t.Context(), s, req)
			if !r.busy() {
				t.Error("not busy while telling")
			}
		}
	}
	r.handle(t.Context(), nil, req)
	for range 2 {
		select {
		case <-started:
		case <-time.After(3 * time.Second):
			t.Fatal("the next request did not start")
		}
	}
	if got := <-told; got != aiwire.RefreshOvertaken || len(told) != 0 {
		t.Errorf("told = %s, and %d more", got, len(told))
	}
}

// 結果ごとに、常駐に知らせる事が違う（分からないときは知らせない）
func TestRefreshRunnerTellsTheResult(t *testing.T) {
	for _, c := range []struct {
		mode   string
		result refreshResult
		want   []string
	}{
		{aiwire.RefreshCompact, refreshDone, []string{"c1:compacted"}},
		{aiwire.RefreshClear, refreshDone, nil},
		{aiwire.RefreshCompact, refreshFailed, []string{"c1:compact:failed"}},
		{aiwire.RefreshCompact, refreshShortened, []string{"c1:compact:shortened"}},
		{aiwire.RefreshClear, refreshOvertaken, []string{"c1:clear:overtaken"}},
		{aiwire.RefreshCompact, refreshUnknown, nil},
	} {
		r, told := testRefreshRunner(c.result)
		r.runOne(t.Context(), nil, aiwire.WatchRefresh{Session: "c1", Mode: c.mode, Text: "x"})
		if !slices.Equal(*told, c.want) {
			t.Errorf("%s %s: told = %v, want %v", c.mode, c.result, *told, c.want)
		}
	}
}

// 頼みをしている間は、十分に知らせたあとでも watch を終えない
func TestWatchStaysWhileBusy(t *testing.T) {
	busy := true
	c := &watchCmd{Deliver: []string{"true"}, Enough: func() bool { return true }, Busy: func() bool { return busy }}
	alive := c.alive()
	if !alive() {
		t.Error("ended while busy")
	}
	busy = false
	if alive() {
		t.Error("goes on after enough")
	}
}
