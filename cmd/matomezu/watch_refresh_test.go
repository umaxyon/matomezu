package main

import (
	"context"
	"slices"
	"testing"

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
	told := make(chan string, 1)
	r.ack = func(_ *home.Server, session, mode, result string) { told <- session + ":" + mode + ":" + result }
	r.inFlight["c1"] = true
	r.handle(t.Context(), nil, aiwire.WatchRefresh{Session: "c1", Mode: aiwire.RefreshClear, Text: "x"})
	if got := <-told; !r.busy() || got != "c1:clear:failed" {
		t.Fatalf("told = %v", got)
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
