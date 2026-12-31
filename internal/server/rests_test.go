package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// restWarned は、h の今の warning のうち W049 の行
func restWarned(h *Hub) []string {
	return slices.DeleteFunc(warningTexts(h), func(l string) bool { return !strings.HasPrefix(l, "W049") })
}

// 期限の計算が終わらない追加プラグインがあっても、次の回からその種類の物だけを休ませて、ほかの期限の過ぎた物は消える。
// 休みのあとも終わらなければ warning になり（有効の設定は変わらない）、終わるようになれば消える
func TestAnExpiryThatDoesNotEndRests(t *testing.T) {
	serial(t, "ふつうの計算が、短い時間切れ shortLimit を越えないようにする")
	eng := testEngine(t)
	store := joinStore(t)
	putBook(t, store, boxed)
	putRoom(t, store, "r1")
	const list = `[{"id":"c1","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"r1","text":"x","bubble":true,"addedAt":"2026-11-05T00:00:00.000Z","removeOnRead":true,"readAt":"2026-11-05T00:01:00.000Z"}},` +
		`{"id":"c2","annotation":"ex9:stuck","anchors":["a"],"props":{}}]`
	if err := store.Apply(storage.Batch{
		Annotations: []storage.PageBody{{Page: "p1", Body: json.RawMessage(list)}},
		Settings:    &storage.UserBody{User: user, Body: json.RawMessage(`{"` + enabledPluginsSetting + `":["ex9"]}`)},
	}); err != nil {
		t.Fatal(err)
	}
	h, err := NewHub(store, eng, changedPlugin(t, eng, "ex9", "subjects: [SHELF, CARD],",
		`subjects: [SHELF, CARD], annotations: [kit.defineAnnotation({ id: "stuck", title: "card", aiDescription: "x", props: z.strictObject({}), expiresAt: (() => { let n = 0; return () => { if (n++ < 2) while (true) {} return null } })() })],`))
	if err != nil {
		t.Fatal(err)
	}
	if on := pluginStates(h); !on["ex9"] {
		t.Fatalf("on = %v, %v", on, warningTexts(h))
	}
	eng.SetLimitForTest(shortLimit)
	at := time.Date(2026, 11, 6, 0, 0, 0, 0, time.UTC)
	expire := func(after time.Duration) string {
		t.Helper()
		if err := h.Expire(at.Add(after)); err != nil {
			t.Fatal(err)
		}
		return string(h.annotations["p1"])
	}
	if got := expire(0); !strings.Contains(got, `"c1"`) || len(restWarned(h)) != 0 {
		t.Fatalf("after the first stop = %s, %v", got, restWarned(h))
	}
	if got := expire(time.Minute); strings.Contains(got, `"c1"`) || !strings.Contains(got, `"c2"`) {
		t.Fatalf("while the plugin rests = %s", got)
	}
	expire(restTime)
	if got := restWarned(h); len(got) != 1 || !strings.Contains(got[0], "ex9") || !strings.Contains(got[0], string(restExpiry)) {
		t.Fatalf("warnings = %v", got)
	}
	if !pluginStates(h)["ex9"] {
		t.Fatal("the plugin was turned off")
	}
	// 3 度目は終わるので、忘れて warning も消える
	if got := expire(2*restTime + time.Minute); !strings.Contains(got, `"c2"`) || len(restWarned(h)) != 0 || len(h.rests) != 0 {
		t.Fatalf("after it ended = %s, %v, %v", got, restWarned(h), h.rests)
	}
}

// 停滞の確かめが終わらない追加プラグインがあっても、次の回からその種類には聞かずに確かめる。抜けた参加者の覚えは、止まった回にも捨てる。
// 休みのあとも終わらなければ warning になり、組み直すと消える
func TestAStallCheckThatDoesNotEndRests(t *testing.T) {
	serial(t, "ふつうの計算が、短い時間切れ shortLimit を越えないようにする")
	s, hub := joinWorld(t, joinStore(t))
	bundle := changedPlugin(t, hub.engine, "ex9", "lockable: true", `lockable: true, aiNudgeRules: { reads: [], rulesFor: () => { while (true) {} } }`)
	if err := hub.addPlugin(bundle); err != nil {
		t.Fatal(err)
	}
	enablePlugins(t, hub, `["ex9"]`)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	if code, got := postPerform(t, s.URL, fmt.Sprintf(`{"action":"@matomezu/taskboard:ticket-add","args":{"project":%q,"name":"鳥","lane":"Doing","assignees":["ひよこ"]}}`, projectOf(t, s.URL))); code != 200 {
		t.Fatalf("ticket-add = %d %s", code, got)
	}
	hub.engine.SetLimitForTest(shortLimit)
	t0 := time.Now().Add(13 * time.Minute)
	check := func(after time.Duration) restNote {
		t.Helper()
		if err := hub.CheckStalls(t0.Add(after)); err != nil {
			t.Fatal(err)
		}
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return hub.rests[restKey{restStalls, "ex9"}]
	}
	hub.mu.Lock()
	hub.setStallLocked("gone", stallNote{})
	hub.setStallLocked(a, hub.stalls[a])
	hub.mu.Unlock()
	if got := check(0); got.times != 1 || hub.ParticipantLive()[a].Stalled {
		t.Fatalf("after the first stop = %+v", got)
	}
	hub.mu.Lock()
	_, gone := hub.stalls["gone"]
	_, kept := hub.stalls[a]
	hub.mu.Unlock()
	if gone || !kept {
		t.Fatalf("the notes: gone %v, kept %v", gone, kept)
	}
	if got := check(time.Minute); got.times != 1 || !hub.ParticipantLive()[a].Stalled {
		t.Fatalf("while the plugin rests = %+v, stalled %v", got, hub.ParticipantLive()[a].Stalled)
	}
	if got := check(restTime); got.times != 2 || len(restWarned(hub)) != 1 {
		t.Fatalf("after the rest = %+v, %v", got, restWarned(hub))
	}
	enablePlugins(t, hub, `[]`)
	if got := restWarned(hub); len(got) != 0 {
		t.Fatalf("warnings without the plugin = %v", got)
	}
}

// 待ち催促の時間切れは計算の全部を休ませ、休みが明けてしばらく時間切れにならなければ、最後まで通った回が無くても忘れる
func TestARestIsForgotten(t *testing.T) {
	t.Parallel()
	h := &Hub{rests: map[restKey]restNote{}}
	at := time.Now()
	err := fmt.Errorf("wrapped: %w", engine.ErrTimedOut)
	if h.restStopped(restWaitNudges, errors.New("other"), at) || !h.restStopped(restWaitNudges, err, at) {
		t.Fatal("only a timeout is a stop")
	}
	if _, all := h.resting(restWaitNudges, at.Add(restTime-time.Second)); !all {
		t.Fatal("it does not rest")
	}
	if _, all := h.resting(restWaitNudges, at.Add(restTime)); all || len(h.rests) != 1 {
		t.Fatalf("after the rest: all %v, %v", all, h.rests)
	}
	if h.resting(restExpiry, at.Add(2*restTime)); len(h.rests) != 0 {
		t.Fatalf("not forgotten: %v", h.rests)
	}
}

// 出来事ごとの計算が終わらないとき、先に作れた文（会話を空にできなかった知らせ）は渡し、休みの間は待たずに答える。休みのあとも終わらなければ、
// 同じ休みの別の計算が通っていても warning になる。アクションを行う前の計算が終わらなければ、そのアクションを断る
func TestACalculationOnAnEventThatDoesNotEndRests(t *testing.T) {
	serial(t, "ふつうの計算が、短い時間切れ shortLimit を越えないようにする")
	s, hub := joinWorld(t, joinStore(t))
	bundle := changedPlugin(t, hub.engine, "ex9", "lockable: true", `lockable: true, aiNudgeRules: { reads: [], rulesFor: () => { while (true) {} } }`)
	const add = `id: "shelf-add",`
	if strings.Count(bundle.Engine, add) != 1 {
		t.Fatalf("ex9 has no %q", add)
	}
	bundle.Engine = strings.Replace(bundle.Engine, add, add+" readsLibrary: () => { while (true) {} },", 1)
	if err := hub.addPlugin(bundle); err != nil {
		t.Fatal(err)
	}
	enablePlugins(t, hub, `["ex9"]`)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	if code, got := postPerform(t, s.URL, fmt.Sprintf(`{"action":"@matomezu/taskboard:ticket-add","args":{"project":%q,"name":"鳥","lane":"Doing","assignees":["ひよこ"]}}`, projectOf(t, s.URL))); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-add = %d %s", code, got)
	}
	hub.engine.SetLimitForTest(shortLimit)
	end := func() (string, time.Duration) {
		t.Helper()
		hub.mu.Lock()
		n := hub.participantNotes[a]
		n.RefreshModes = []string{aiwire.RefreshClear}
		n.RefreshLent = refreshLent{Mode: aiwire.RefreshClear, Text: "x", Session: "SA"}
		hub.participantNotes[a] = n
		hub.mu.Unlock()
		at := time.Now()
		got, err := hub.TurnEndDue("SA")
		if err != nil || !strings.Contains(got, "could not be cleared") {
			t.Fatalf("turn end = %q, %v", got, err)
		}
		return got, time.Since(at)
	}
	key := restKey{restWork, "ex9"}
	stops := func() int {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return hub.rests[key].times
	}
	end()
	if got := stops(); got != 1 || len(restWarned(hub)) != 0 {
		t.Fatalf("after the first stop = %d, %v", got, restWarned(hub))
	}
	if _, took := end(); stops() != 1 || took > shortLimit/2 {
		t.Fatalf("while it rests: %d stops, took %v", stops(), took)
	}
	hub.mu.Lock()
	for k, r := range hub.rests {
		r.until = time.Now().Add(-time.Second)
		hub.rests[k] = r
	}
	hub.mu.Unlock()
	if list, err := hub.roomsNow(time.Now()); err != nil || list.states["ひよこ"].activity != "working" {
		t.Fatalf("rooms = %+v, %v", list, err)
	}
	end()
	if got := restWarned(hub); len(got) != 1 || !strings.Contains(got[0], "ex9") || !strings.Contains(got[0], string(restWork)) {
		t.Fatalf("warnings = %v (%d stops)", got, stops())
	}
	if code, got := postPerform(t, s.URL, `{"action":"ex9:shelf-add","args":{"name":"x"}}`); code != 200 || !strings.Contains(got, engine.KindTimedOut) || !strings.Contains(got, "nothing was changed") {
		t.Fatalf("an action whose needs do not end = %d %s", code, got)
	}
}

// 作業を読む計算が休みの間、どの口もエンジンに聞かず、有る物を残し、一覧は様子だけ「分からない」と答える。参加を伝える文は、抜けた事を 1 度だけ伝える
func TestWhatIsNotReadWhileItRestsIsKeptOrTold(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","refreshable":true}`, nil)
	until := time.Now().Add(restTime)
	hub.mu.Lock()
	hub.rests = map[restKey]restNote{{restWork, ""}: {1, until}, {restInstructions, ""}: {1, until}}
	room := hub.actorOfParticipantHeld(a).Workroom
	hub.enqueueWake(wakeItem{participant: a, kind: wakeHandoff, line: "clear it", handoff: engine.WorkKey{}})
	if lines := hub.takeCallLines(a); slices.Contains(lines, "clear it") {
		t.Errorf("a handoff that cannot be read is told: %q", lines)
	}
	if !slices.ContainsFunc(hub.wakeQueue[a], func(q wakeItem) bool { return q.kind == wakeHandoff }) {
		t.Error("a handoff that cannot be read is dropped")
	}
	if hub.mergeNudgeSpentLocked(wakeItem{participant: a, kind: wakeMerge, mergeOf: &mergeOf{}}) {
		t.Error("a merge nudge that cannot be read is dropped")
	}
	text := hub.joinedTextHeld(participantRecord{ID: a, Workroom: room, AI: "claude"}, nil, 0)
	if strings.Count(text, briefingMissing) != 1 || strings.Count(text, instructionsMissing) != 1 {
		t.Errorf("joined text = %q", text)
	}
	if short := hub.joinedTextHeld(participantRecord{ID: a, Workroom: room, AI: "claude"}, nil, 100); strings.Contains(short, instructionsMissing) {
		t.Errorf("the short text = %q", short)
	}
	// 休みの間の利用者トリガートークは、読めるようになってから、そのときの作業を覚える
	hub.userTalkedOnLocked(a, room)
	if hub.stallFactsLocked(a, true); !hub.stalls[a].talkUnread {
		t.Error("a talk whose work cannot be read is forgotten")
	}
	hub.mu.Unlock()
	if got, err := hub.TurnEndDue("SA"); err != nil || got != "" {
		t.Errorf("turn end = %q, %v", got, err)
	}
	list, err := hub.roomsNow(time.Now())
	if err != nil || list.states["ひよこ"] != (roomState{"unknown", roomAlive}) || list.nextLapse.IsZero() || list.nextLapse.After(until) {
		t.Errorf("rooms = %+v, %v", list, err)
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	now := until.Add(time.Second)
	if got := hub.restUntil(restWork, now); !got.Equal(now.Add(restTime)) {
		t.Errorf("a failure after the rest is tried again at %v, now %v", got, now)
	}
	hub.rests = nil
	if hub.stallFactsLocked(a, true); hub.stalls[a].talkUnread {
		t.Error("the work of a talk is not read after the rest")
	}
}
