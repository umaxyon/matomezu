package server

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// repliedOf は、セッション session の、呼び出しの結果に載せてまだ確かめていない知らせ
func repliedOf(t *testing.T, srv, session string) aiwire.RepliedNotices {
	t.Helper()
	got, _ := call(t, "POST", srv+"/api/ai/replied-notices", `{"sessionId":"`+session+`"}`, nil)
	var out aiwire.RepliedNotices
	if err := json.Unmarshal([]byte(got), &out); err != nil {
		t.Fatalf("replied-notices = %s", got)
	}
	return out
}

// answerReplies は、セッション session の確かめた答えを送る
func answerReplies(t *testing.T, srv, session string, heard, unheard []string) {
	t.Helper()
	body, _ := json.Marshal(aiwire.HeardReplies{SessionID: session, Heard: heard, Unheard: unheard})
	if got, _ := call(t, "POST", srv+"/api/ai/replied-notices/heard", string(body), nil); strings.TrimSpace(got) != "{}" {
		t.Fatalf("heard = %s", got)
	}
}

// checksRepliesOf は、セッション session のフックとして、呼び出しの結果に載せた知らせを確かめると名乗る
func checksRepliesOf(t *testing.T, srv, host, session string) {
	t.Helper()
	call(t, "POST", srv+"/api/ai/context-use", `{"sessionId":"`+session+`","host":"`+host+`","event":"tool-used","tool":"k","checksReplies":true}`, nil)
}

// 確かめると名乗らないセッションの参加者には、呼び出しの結果に載せたら渡せたとする
func TestNoticeOnAReplyIsDeliveredUnlessTheHookChecks(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, b)
	sendMessage(t, s.URL, a, "すずめ", "one")
	if n := noticeOf(t, s.URL, b); !strings.Contains(n, `"one"`) {
		t.Fatalf("notice = %q", n)
	}
	if got := repliedOf(t, s.URL, "SB"); len(got.Notices) != 0 || len(hub.wakeQueue[b]) != 0 {
		t.Fatalf("kept after the reply: %+v", got)
	}
}

// 確かめると名乗ったセッションの参加者には、渡っていなかった物だけを、起こす知らせで流し直す。答えが来るまでは、次の呼び出しの結果にも通り道にも渡さない
func TestUnheardNoticeOnAReplyWakesAgain(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, b)
	checksRepliesOf(t, s.URL, "200", "SB")
	sendMessage(t, s.URL, a, "すずめ", "one")
	sendMessage(t, s.URL, a, "すずめ", "two")
	before := time.Now()
	if n := noticeOf(t, s.URL, b); !strings.Contains(n, `"one"`) || !strings.Contains(n, `"two"`) {
		t.Fatalf("notice = %q", n)
	}
	line := hub.OpenWakesWith("200", "", "", WakeLimits{})
	if got := wakes(hub, line); len(got) != 0 {
		t.Fatalf("a notice on a reply flowed before the answer: %q", got)
	}
	if n := noticeOf(t, s.URL, b); n != "" {
		t.Fatalf("a notice came with two replies: %q", n)
	}
	got := repliedOf(t, s.URL, "SB")
	if len(got.Notices) != 2 || !strings.Contains(got.Notices[0].Text, `"one"`) || got.Since.Before(before.Add(-time.Second)) {
		t.Fatalf("replied = %+v", got)
	}
	answerReplies(t, s.URL, "SB", []string{got.Notices[1].ID}, []string{got.Notices[0].ID})
	if n := noticeOf(t, s.URL, b); n != "" {
		t.Fatalf("an unheard notice went on a reply again though a line reaches: %q", n)
	}
	if got := wakes(hub, line); len(got) != 1 || !strings.Contains(got[0], `"one"`) {
		t.Fatalf("wakes = %q", got)
	}
	if got := repliedOf(t, s.URL, "SB"); len(got.Notices) != 0 || len(hub.wakeQueue[b]) != 0 {
		t.Fatalf("kept after the answers: %+v", got)
	}
}

// 通り道が無ければ、渡っていない物は、渡ったと分かるまで次の呼び出しの結果に載せる
func TestUnheardNoticeWithoutALineComesWithReplies(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, b)
	checksRepliesOf(t, s.URL, "200", "SB")
	sendMessage(t, s.URL, a, "すずめ", "one")
	for i := range 4 {
		if n := noticeOf(t, s.URL, b); !strings.Contains(n, `"one"`) {
			t.Fatalf("notice = %q", n)
		}
		got := repliedOf(t, s.URL, "SB")
		if len(got.Notices) != 1 {
			t.Fatalf("replied = %+v", got)
		}
		if i == 3 {
			answerReplies(t, s.URL, "SB", []string{got.Notices[0].ID}, nil)
		} else {
			answerReplies(t, s.URL, "SB", nil, []string{got.Notices[0].ID})
		}
	}
	if n := noticeOf(t, s.URL, b); n != "" || len(hub.wakeQueue[b]) != 0 {
		t.Fatalf("still handed: %q", n)
	}
}

// 確かめる文は、続けた指示も含めて、呼び出しの結果に載せた文のまま（指示だけが渡らなかったときも、渡っていないと分かるように）
func TestRepliedNoticeAsksForTheTextWithItsInstructions(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, b)
	checksRepliesOf(t, s.URL, "200", "SB")
	sendMessage(t, s.URL, a, "すずめ", "one")
	given := noticeOf(t, s.URL, b)
	if got := repliedOf(t, s.URL, "SB"); len(got.Notices) != 1 || got.Notices[0].Text != given || !strings.HasSuffix(given, messageWorkflow) {
		t.Fatalf("given %q, asked %+v", given, got)
	}
}

// 呼び出しの結果に載せた印は、置き場所に残す形にも残る
func TestRepliedNoticeIsKeptAsReplied(t *testing.T) {
	t.Parallel()
	at := time.Now().UTC().Round(0)
	body, _ := json.Marshal(keepWake(wakeItem{seq: 1, participant: "p", line: "x", replied: at, repliedText: "x y", event: "note", unheard: true}))
	var k keptWake
	if err := json.Unmarshal(body, &k); err != nil {
		t.Fatal(err)
	}
	if it := k.item(); !it.replied.Equal(at) || it.repliedText != "x y" || it.event != "note" || !it.unheard {
		t.Fatalf("item = %+v", it)
	}
}

// 呼び出しの結果に載せた「参加しました」が渡っていなければ、伝えていないことに戻し、参加の知らせで起こして、次の呼び出しの結果でもう一度伝える
func TestUnheardJoinedTextIsToldAgain(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	hub.mu.Lock()
	hub.checksReplies = map[string]bool{b: true}
	hub.mu.Unlock()
	first := noticeOf(t, s.URL, b)
	if !strings.Contains(first, "You joined matomezu") {
		t.Fatalf("first = %q", first)
	}
	got := repliedOf(t, s.URL, "SB")
	if len(got.Notices) != 1 || got.Notices[0].Text != first {
		t.Fatalf("replied = %+v", got)
	}
	answerReplies(t, s.URL, "SB", nil, []string{got.Notices[0].ID})
	if w := wakes(hub, hub.OpenWakesWith("200", "", "", WakeLimits{})); len(w) != 1 || !strings.Contains(w[0], "joined as すずめ") {
		t.Fatalf("wakes = %q", w)
	}
	if again := noticeOf(t, s.URL, b); again != first {
		t.Fatalf("again = %q", again)
	}
	got = repliedOf(t, s.URL, "SB")
	answerReplies(t, s.URL, "SB", []string{got.Notices[0].ID}, nil)
	if n := noticeOf(t, s.URL, b); n != "" {
		t.Fatalf("told a third time: %q", n)
	}
}

// ターンが動いていて渡せなかった知らせは、間を置いている間も、後ろの物と順に呼び出しの結果に載る
func TestFailedWakeComesWithTheNextReplyInOrder(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, b)
	sendMessage(t, s.URL, a, "すずめ", "one")
	sendMessage(t, s.URL, a, "すずめ", "two")
	line, now := hub.OpenWakesWith("200", "", "", WakeLimits{}), time.Now()
	out, ok := hub.nextWake(line, now)
	if !ok {
		t.Fatal("nothing flowed")
	}
	hub.AckWake(line.id, out.ID, aiwire.WakeFailed, now)
	n := noticeOf(t, s.URL, b)
	if one, two := strings.Index(n, `"one"`), strings.Index(n, `"two"`); one < 0 || two < one {
		t.Fatalf("notice = %q", n)
	}
}

// ターンが終われば、渡せずに間を置いている知らせをすぐ流す。会話が動くまで渡せないと答えた通り道の物は、その答えを待つ
func TestTurnEndRetriesFailedWakes(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		result string
		flows  bool
	}{{aiwire.WakeFailed, true}, {aiwire.WakeHeld, false}} {
		s, hub := joinWorld(t, joinStore(t))
		a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
		b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
		noticeOf(t, s.URL, b)
		sendMessage(t, s.URL, a, "すずめ", "one")
		line, now := hub.OpenWakesWith("200", "", "", WakeLimits{}), time.Now()
		out, ok := hub.nextWake(line, now)
		if !ok {
			t.Fatal("nothing flowed")
		}
		hub.AckWake(line.id, out.ID, c.result, now)
		if _, ok := hub.nextWake(line, now); ok {
			t.Fatalf("%s: flowed again at once", c.result)
		}
		call(t, "POST", s.URL+"/api/ai/context-use", `{"sessionId":"SB","host":"200","event":"turn-ended"}`, nil)
		if _, ok := hub.nextWake(line, now); ok != c.flows {
			t.Errorf("%s: after the turn ended, flowed = %v, want %v", c.result, ok, c.flows)
		}
	}
}
