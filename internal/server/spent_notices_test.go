package server

import (
	"encoding/json"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

const (
	stallText = "You have had no movement for"
	mergeText = "You ended your turn while holding your current work"
)

// workingAI は、作業中の AI 1 人（セッション SA、AI のプログラム 100）と、その常駐
type workingAI struct {
	t     *testing.T
	url   string
	store storage.Storage
	hub   *Hub
	id    string
	at    time.Time // 最後に停滞を確かめた時点
}

func newWorkingAI(t *testing.T) *workingAI {
	t.Helper()
	store := joinStore(t)
	s, hub := joinWorld(t, store)
	w := &workingAI{t: t, url: s.URL, store: store, hub: hub, id: joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ"), at: time.Now()}
	noticeOf(t, w.url, w.id)
	w.work("鳥")
	w.useTool() // 続行催促のあとは、ツールを使うまで停滞を知らせない
	return w
}

// work は、新しいチケット name を今の作業にし、続行催促まで済ませる
func (w *workingAI) work(name string) {
	w.t.Helper()
	if code, got := postPerform(w.t, w.url, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+projectOf(w.t, w.url)+`","name":"`+name+`","lane":"Doing","assignees":["ひよこ"],"makeCurrent":true}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		w.t.Fatalf("ticket-add = %d %s", code, got)
	}
	if got, err := w.hub.TurnEndDue("SA"); err != nil || got == "" {
		w.t.Fatalf("no nudge to go on: %q %v", got, err)
	}
}

// stall は、20 分動かないまま停滞を確かめる
func (w *workingAI) stall() {
	w.t.Helper()
	w.at = w.at.Add(20 * time.Minute)
	if err := w.hub.CheckStalls(w.at); err != nil {
		w.t.Fatal(err)
	}
}

func (w *workingAI) useTool() {
	w.t.Helper()
	if err := w.hub.HeardHookEvent("SA", aiProgram{}, aiwire.EventToolUsed, hookTool{}, w.at.Add(time.Minute)); err != nil {
		w.t.Fatal(err)
	}
}

func (w *workingAI) startTurn() {
	w.t.Helper()
	call(w.t, "POST", w.url+"/api/ai/talked", `{"sessionId":"SA","woken":true}`, nil)
}

func (w *workingAI) endTurn(head string, only int) {
	w.t.Helper()
	if err := w.hub.HeardTurnBranch("SA", aiProgram{}, aiwire.TurnBranch{Branch: "feat/x", Only: only, Head: head}); err != nil {
		w.t.Fatal(err)
	}
}

// queued は、キューにある、文に text を含む知らせの数
func (w *workingAI) queued(text string) int {
	w.hub.mu.Lock()
	defer w.hub.mu.Unlock()
	n := 0
	for _, it := range w.hub.wakeQueue[w.id] {
		n += strings.Count(it.line, text)
	}
	return n
}

// woken は、新しくつないだ通り道に流れる、文に text を含む知らせの数
func (w *workingAI) woken(text string) int {
	line := w.hub.OpenWakesWith("100", "", "", WakeLimits{})
	defer w.hub.CloseWakes(line)
	return strings.Count(strings.Join(wakes(w.hub, line), "\n"), text)
}

func (w *workingAI) want(why string, got, want int) {
	w.t.Helper()
	if got != want {
		w.t.Fatalf("%s: %d, want %d", why, got, want)
	}
}

// 届く通り道の無い間に停滞をくり返しても、停滞の知らせは溜まらない。動きだしたら起こす知らせにならず、呼び出しの結果にも載らない
func TestStallNoticeIsDroppedWhenTheAIMoves(t *testing.T) {
	t.Parallel()
	w := newWorkingAI(t)
	for range 3 {
		w.stall()
		w.want("queued while stalled", w.queued(stallText), 1)
		w.useTool()
		w.want("queued after it moved", w.queued(stallText), 0)
	}
	w.want("woken after it moved", w.woken(stallText), 0)
	w.stall()
	w.want("on the reply to its own call", strings.Count(noticeOf(t, w.url, w.id), stallText), 0)
	w.stall()
	w.want("woken while stalled", w.woken(stallText), 1)
}

// 渡さずに捨てたら知らせた覚えも消し、ツールを使わないまままた停滞すれば知らせる
func TestDroppedStallNoticeIsToldAtTheNextStall(t *testing.T) {
	t.Parallel()
	w := newWorkingAI(t)
	w.stall()
	w.startTurn()
	w.want("queued after a turn started", w.queued(stallText), 0)
	w.hub.mu.Lock()
	st := w.hub.stalls[w.id]
	st.turnStartedAt = ""
	w.hub.stalls[w.id] = st
	w.hub.mu.Unlock()
	w.stall()
	w.want("woken at the next stall", w.woken(stallText), 1)
}

// 通り道に貸している間に AI が動いても捨てない: 会話を起こしていれば中身は次の呼び出しの結果に載り、渡せずに戻れば渡さない
func TestLentStallNoticeWaitsForTheLine(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		result string
		ended  bool // 取りに来ないまま、起こされたターンが終わった
		want   int
	}{
		{aiwire.WakeWoken, false, 1},
		{aiwire.WakeWoken, true, 0},
		{aiwire.WakeFailed, false, 0},
		{aiwire.WakeAbsent, false, 0},
		{aiwire.WakeHeld, false, 0},
	} {
		w := newWorkingAI(t)
		w.stall()
		line := w.hub.OpenWakesWith("100", "", "", WakeLimits{})
		var id string
		for range 5 { // 作業が替わった知らせの後ろに居る
			it, ok := w.hub.nextWake(line, time.Now())
			if !ok {
				t.Fatalf("%s: the stall notice did not go out", c.result)
			}
			if strings.Contains(it.Text, stallText) {
				id = it.ID
				break
			}
			w.hub.AckWake(line.id, it.ID, aiwire.WakeDelivered, time.Now())
		}
		w.startTurn()
		w.want(c.result+": queued while lent", w.queued(stallText), 1)
		w.hub.AckWake(line.id, id, c.result, time.Now())
		if c.ended {
			if err := w.hub.HeardHookEvent("SA", aiProgram{}, aiwire.EventTurnEnded, hookTool{}, time.Now()); err != nil {
				t.Fatal(err)
			}
		}
		w.want(c.result+": on the next reply", strings.Count(noticeOf(t, w.url, w.id), stallText), c.want)
		w.want(c.result+": left in the queue", w.queued(stallText), 0)
	}
}

// 起動し直しでキューに残った停滞の知らせは、知らせ直した物と重ならない
func TestKeptStallNoticeIsNotToldTwiceAfterARestart(t *testing.T) {
	t.Parallel()
	w := newWorkingAI(t)
	w.stall()
	_, w.hub = joinWorld(t, w.store)
	w.want("kept over the restart", w.queued(stallText), 1)
	w.stall()
	w.want("woken after the restart", w.woken(stallText), 1)
}

// まだ合っているマージ催促は、起動し直しても残る
func TestKeptMergeNudgeOutlivesARestart(t *testing.T) {
	t.Parallel()
	w := newWorkingAI(t)
	w.endTurn("h1", 2)
	_, w.hub = joinWorld(t, w.store)
	w.want("woken after the restart", w.woken(mergeText), 1)
}

// まだ渡していないマージ催促は、取り込まれたか、先頭が進んだか、作業が替わったら捨てる。捨てた物は、また合うようになれば催促する
func TestMergeNudgeIsDroppedWhenItNoLongerHolds(t *testing.T) {
	t.Parallel()
	w := newWorkingAI(t)
	w.endTurn("h1", 2)
	w.want("queued", w.queued(mergeText), 1)
	w.endTurn("h1", 0)
	w.want("queued after the merge", w.queued(mergeText), 0)
	w.endTurn("h1", 2)
	w.endTurn("h2", 3)
	w.want("queued after the head moved", w.queued(mergeText), 1)
	w.useTool()
	w.want("queued after a tool was used", w.queued(mergeText), 1)
	w.work("次")
	w.want("on the reply after the work changed", strings.Count(noticeOf(t, w.url, w.id), mergeText), 0)
	w.endTurn("h2", 3)
	w.want("woken for the new work", w.woken(mergeText), 1)
	w.endTurn("h2", 3)
	w.want("queued again for the same head", w.queued(mergeText), 0)
}

// 応えを待たなくなった伝言・マークの知らせは、呼び出しの結果にも載せない
func TestEndedNoteIsNotOnAReply(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	room := workroomOf(hub, a)
	for _, ended := range []bool{false, true} {
		hub.mu.Lock()
		hub.annotations["p1"] = json.RawMessage(`[{"id":"n1"}]`)
		hub.wakeOnAwaited([]engine.Awaited{{Workroom: room, Page: "p1", Annotation: json.RawMessage(`{"id":"n1"}`)}})
		if ended {
			hub.dropAwaitingEnded([]engine.AwaitingEnded{{Page: "p1", ID: "n1"}})
		}
		hub.mu.Unlock()
		if got := noticeOf(t, s.URL, a); strings.Contains(got, "note/mark") == ended {
			t.Errorf("ended %v: notice = %q", ended, got)
		}
	}
}

// 渡さないうちに今の作業がまた替わったら、知らせは後の 1 通にまとまり、前の作業がどうなったかだけが頭に残る。
// 渡している途中だった前の 1 通は、渡せずに戻ったら捨てる
func TestWorkChangesWaitAsOneNotice(t *testing.T) {
	t.Parallel()
	const reading = "Read it: read_records"
	for _, lent := range []bool{false, true} {
		w := newWorkingAI(t)
		noticeOf(t, w.url, w.id)
		w.work("二")
		var line *wakeLine
		var out aiwire.WakeOut
		if lent {
			line = w.hub.OpenWakesWith("100", "", "", WakeLimits{})
			out, _ = w.hub.nextWake(line, time.Now())
		}
		w.work("三")
		w.work("四")
		if lent {
			w.hub.AckWake(line.id, out.ID, aiwire.WakeFailed, time.Now())
		}
		got := noticeOf(t, w.url, w.id)
		w.want("notices that tell what to read", strings.Count(got, reading), 1)
		for _, part := range []string{"had changed from T-0001 鳥 to T-0002 二. T-0001 鳥 is", "what belongs to T-0001 鳥 in its record, write it before", "had changed from T-0002 二 to T-0003 三.", "Your current work changed from T-0003 三 to T-0004 四."} {
			w.want("lent "+strconv.FormatBool(lent)+": "+part, strings.Count(got, part), 1)
		}
	}
}

// まとめた知らせの、前の作業がどうなったかの文は、利用者の頼みの印の付いた行に入らない（前に替えたのが、自動で決まった管理者の AI なら、利用者の頼みではない）。
// そのあと利用者が続けて替えても同じ
func TestReplacedWorkChangeIsNotTheUsersRequest(t *testing.T) {
	t.Parallel()
	for _, lent := range []bool{false, true} {
		store := joinStore(t)
		s, hub := joinWorld(t, store)
		admin := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ") // 最初の受け入れで自動的に管理者になる。利用者が選んだ管理者ではないので、印は付かない
		w := &workingAI{t: t, url: s.URL, store: store, hub: hub, id: joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ"), at: time.Now()}
		w.work("鳥")
		noticeOf(t, w.url, w.id)
		got, _ := call(t, "POST", w.url+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+projectOf(t, w.url)+`","name":"二","lane":"Doing","assignees":["ひよこ"],"makeCurrent":true}}`, map[string]string{aiwire.ParticipantHeader: admin})
		if !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add = %s", got)
		}
		var line *wakeLine
		var out aiwire.WakeOut
		if lent {
			line = w.hub.OpenWakesWith("100", "", "", WakeLimits{})
			out, _ = w.hub.nextWake(line, time.Now())
			w.want("the work change is lent", strings.Count(out.Text, "to T-0002 二."), 1)
		}
		for _, name := range []string{"三", "四"} {
			if _, got := postPerform(t, w.url, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+projectOf(t, w.url)+`","name":"`+name+`","lane":"Doing","assignees":["ひよこ"],"makeCurrent":true},"client":"c1"}`); !strings.Contains(got, `"ok":true`) {
				t.Fatalf("ticket-add from the window = %s", got)
			}
		}
		if lent {
			w.hub.AckWake(line.id, out.ID, aiwire.WakeFailed, time.Now())
		}
		told := noticeOf(t, w.url, w.id)
		past, marked := 0, 0
		for line := range strings.SplitSeq(told, "\n") {
			if strings.HasPrefix(line, "matomezu (from plugin @matomezu/base) "+aiwire.AsUserMark+": ") {
				marked++
				w.want("the current change on the marked line", strings.Count(line, "Your current work changed from T-0003 三 to T-0004 四."), 1)
				w.want("past changes on the marked line", strings.Count(line, "Before this,"), 0)
			}
			if strings.HasPrefix(line, "matomezu (from plugin @matomezu/base): ") {
				past += strings.Count(line, "Before this,")
				w.want("the current change is after the past ones", marked, 0)
			}
		}
		w.want("marked lines", marked, 1)
		w.want("past changes on the lines without the mark", past, 2)
	}
}

// AI が自分で作業を替えたとき、渡している途中だった前の 1 通が渡せずに戻っても届かず、まとめた 1 通が届く。前の 1 通が残っていなければ、結果の知らせだけで伝える
func TestOwnWorkChangeReplacesTheNoticeLeftBehind(t *testing.T) {
	t.Parallel()
	const old, now = "Your current work changed from T-0001 鳥 to T-0002 二.", "Your current work changed from T-0002 二 to T-0003 三."
	for _, left := range []bool{false, true} {
		w := newWorkingAI(t)
		for _, add := range []string{`"name":"二","makeCurrent":true`, `"name":"三"`} {
			if _, got := postPerform(t, w.url, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+projectOf(t, w.url)+`","lane":"Doing","assignees":["ひよこ"],`+add+`}}`); !strings.Contains(got, `"ok":true`) {
				t.Fatalf("ticket-add = %s", got)
			}
		}
		third := ""
		for id, r := range recordsOf(t, w.url, "@matomezu/taskboard:ticket") {
			if r["name"] == "三" {
				third = id
			}
		}
		line := w.hub.OpenWakesWith("100", "", "", WakeLimits{})
		var lent aiwire.WakeOut
		for !strings.Contains(lent.Text, old) {
			var ok bool
			if lent, ok = w.hub.nextWake(line, time.Now()); !ok {
				t.Fatal("the work change did not go out")
			}
			if !left || !strings.Contains(lent.Text, old) {
				w.hub.AckWake(line.id, lent.ID, aiwire.WakeDelivered, time.Now())
			}
		}
		got, _ := call(t, "POST", w.url+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-start","args":{},"on":{"record":"`+third+`"}}`, map[string]string{aiwire.ParticipantHeader: w.id})
		w.want("on the result", strings.Count(got, now), 1)
		if left {
			w.hub.AckWake(line.id, lent.ID, aiwire.WakeFailed, time.Now())
		}
		rest := strings.Join(wakes(w.hub, line), "\n") + noticeOf(t, w.url, w.id)
		w.want("the old notice", strings.Count(rest, old), 0)
		want := 0
		if left {
			want = 1
		}
		w.want("the merged notice", strings.Count(rest, now), want)
	}
}
