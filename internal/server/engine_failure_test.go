package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// withBrokenEngine は、どの計算も error で答えるエンジンに替えて run を行い、元のエンジンに戻す（run は h.mu を持って呼ばれる）
func withBrokenEngine(h *Hub, run func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	was := h.engine
	h.engine = &engine.Engine{}
	defer func() { h.engine = was }()
	run()
}

// 会話を空にする頼みが有るかを読めない間は、キューの頼みを捨ても渡しもせず、後ろの知らせは渡す。読めて、もう無いと分かれば捨てる
func TestAHandoffWaitsWhileItCannotBeRead(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","refreshable":true}`, nil)
	it := wakeItem{participant: a, kind: wakeHandoff, line: "clear it", handoff: engine.WorkKey{}}
	kept := func() bool {
		return slices.ContainsFunc(hub.wakeQueue[a], func(q wakeItem) bool { return q.kind == wakeHandoff })
	}
	withBrokenEngine(hub, func() {
		hub.takeCallLines(a)
		hub.enqueueWake(it)
		hub.enqueueWake(wakeItem{participant: a, kind: wakeHost, line: "behind it"})
		if lines := hub.takeCallLines(a); !slices.Contains(lines, "behind it") || slices.Contains(lines, "clear it") {
			t.Errorf("lines while the handoff cannot be read = %q", lines)
		}
		if !kept() {
			t.Error("a handoff is dropped though it could not be read")
		}
	})
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if lines := hub.takeCallLines(a); slices.Contains(lines, "clear it") || kept() {
		t.Errorf("a handoff of no work is kept or told: %q", lines)
	}
}

// ワークルームの物を伝える文を作れなければ、黙って抜かずに伝える。参加の文では字数に収まるときだけ、常駐メッセージでは利用者の頼みの印の無い別の行で
func TestTheBriefingTellsWhenItCouldNotBeMade(t *testing.T) {
	t.Parallel()
	_, hub := joinWorld(t, joinStore(t))
	withBrokenEngine(hub, func() {
		if got := hub.joinedBriefingOrMissing("r1", 20000); got != briefingMissing {
			t.Errorf("briefing = %q", got)
		}
		if got := hub.joinedBriefingOrMissing("r1", 10); got != "" {
			t.Errorf("a briefing over its budget = %q", got)
		}
		m := engine.HostMessage{Workroom: "r1", Text: "x", Plugin: "@foo/p", Briefing: engine.BriefingWork}
		if got, want := hub.hostMessageLineHeld(m, true), pluginRequestLine("@foo/p", "x")+"\n"+hostLine(briefingMissing); got != want {
			t.Errorf("message = %q, want %q", got, want)
		}
	})
}

// AI の引数の id の入る所を時間内に出せなければ、確かめずに進まず timed-out で断る
func TestIdsThatCannotBeFoundInTimeAreRefused(t *testing.T) {
	t.Parallel()
	if reason, detail := idPathsRefusal("a:b", fmt.Errorf("engine: %w", engine.ErrTimedOut)); reason != "timed-out" || detail == "" {
		t.Errorf("a timeout = %q %q", reason, detail)
	}
	for _, err := range []error{nil, errors.New("engine: broken")} {
		if reason, _ := idPathsRefusal("a:b", err); reason != "" {
			t.Errorf("%v = %q", err, reason)
		}
	}
}

// 別の版で書いたレコードを今の版に合わせられなくても、その id は使わない物として覚える（同じ id へ書くアクションが上書きしない）
func TestRecordsOfAnotherVersionStayHiddenWhenTheyCannotBeMatched(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putNewer(t, store, workroomKind, "r-new", `{"id":"r-new"}`)
	_, hub := joinWorld(t, store)
	withBrokenEngine(hub, func() {
		hub.hiddenRecords = nil
		if err := hub.matchRecordVersions(hub.kinds); err == nil {
			t.Error("matchRecordVersions tells no error")
		}
		if !hub.hiddenRecords[recordKey{workroomKind, "r-new"}] {
			t.Error("a record of another version is not hidden")
		}
	})
}

// 1 つの並びの期限を確かめられなくても、ほかの並びの期限の過ぎたアノテーションは消える（確かめられない並びはそのまま）
func TestExpiryGoesOnPastAListThatFails(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	putRoom(t, store, "r1")
	const note = `[{"id":"c1","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"r1","text":"x","bubble":true,"addedAt":"2026-11-02T00:00:00.000Z","readAt":"2026-11-02T00:01:00.000Z","talkedAt":"2026-11-02T00:02:00.000Z","removeOnRead":false}}]`
	if err := store.Apply(storage.Batch{Annotations: []storage.PageBody{{Page: "p1", Body: json.RawMessage(note)}}}); err != nil {
		t.Fatal(err)
	}
	_, hub := joinWorld(t, store)
	hub.mu.Lock()
	hub.annotations["x1"] = json.RawMessage(`{`)
	hub.bookAnnotations["x2"] = json.RawMessage(`{`)
	hub.mu.Unlock()
	if err := hub.Expire(time.Date(2026, 11, 3, 0, 0, 0, 0, time.UTC)); err != nil {
		t.Fatal(err)
	}
	if got := heldAnnotations(hub, "p1"); len(got) != 0 {
		t.Errorf("annotations of p1 = %v", got)
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if string(hub.annotations["x1"]) != `{` || string(hub.bookAnnotations["x2"]) != `{` {
		t.Errorf("the lists that failed changed: %s, %s", hub.annotations["x1"], hub.bookAnnotations["x2"])
	}
	delete(hub.annotations, "x1")
	delete(hub.bookAnnotations, "x2")
}
