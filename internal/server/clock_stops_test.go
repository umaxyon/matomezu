package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// clockWarned は、h の今の warning のうち W049 の行
func clockWarned(h *Hub) []string {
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
	if got := expire(0); !strings.Contains(got, `"c1"`) || len(clockWarned(h)) != 0 {
		t.Fatalf("after the first stop = %s, %v", got, clockWarned(h))
	}
	if got := expire(time.Minute); strings.Contains(got, `"c1"`) || !strings.Contains(got, `"c2"`) {
		t.Fatalf("while the plugin rests = %s", got)
	}
	expire(clockRest)
	if got := clockWarned(h); len(got) != 1 || !strings.Contains(got[0], "ex9") || !strings.Contains(got[0], string(clockExpiry)) {
		t.Fatalf("warnings = %v", got)
	}
	if !pluginStates(h)["ex9"] {
		t.Fatal("the plugin was turned off")
	}
	// 3 度目は終わるので、忘れて warning も消える
	if got := expire(2*clockRest + time.Minute); !strings.Contains(got, `"c2"`) || len(clockWarned(h)) != 0 || len(h.clockStops) != 0 {
		t.Fatalf("after it ended = %s, %v, %v", got, clockWarned(h), h.clockStops)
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
	check := func(after time.Duration) clockStop {
		t.Helper()
		if err := hub.CheckStalls(t0.Add(after)); err != nil {
			t.Fatal(err)
		}
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return hub.clockStops[clockKey{clockStalls, "ex9"}]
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
	if got := check(clockRest); got.times != 2 || len(clockWarned(hub)) != 1 {
		t.Fatalf("after the rest = %+v, %v", got, clockWarned(hub))
	}
	enablePlugins(t, hub, `[]`)
	if got := clockWarned(hub); len(got) != 0 {
		t.Fatalf("warnings without the plugin = %v", got)
	}
}

// 待ち催促の時間切れは計算の全部を休ませ、休みが明けてしばらく時間切れにならなければ、最後まで通った回が無くても忘れる
func TestAClockStopIsForgotten(t *testing.T) {
	t.Parallel()
	h := &Hub{clockStops: map[clockKey]clockStop{}}
	at := time.Now()
	err := fmt.Errorf("wrapped: %w", engine.ErrTimedOut)
	if h.clockStopped(clockWaitNudges, errors.New("other"), at) || !h.clockStopped(clockWaitNudges, err, at) {
		t.Fatal("only a timeout is a stop")
	}
	if _, all := h.clockResting(clockWaitNudges, at.Add(clockRest-time.Second)); !all {
		t.Fatal("it does not rest")
	}
	if _, all := h.clockResting(clockWaitNudges, at.Add(clockRest)); all || len(h.clockStops) != 1 {
		t.Fatalf("after the rest: all %v, %v", all, h.clockStops)
	}
	if h.clockResting(clockExpiry, at.Add(2*clockRest)); len(h.clockStops) != 0 {
		t.Fatalf("not forgotten: %v", h.clockStops)
	}
}
