package server

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/process"
	"github.com/umaxyon/matomezu/internal/storage"
)

// claudeIn は、プロセス id host のプログラムが会話 session で MCP を立てた AI（Claude Code の形: join はセッション id を運ばず、フックが link で結ぶ）として参加を頼み、
// 名前 room のワークルームに受け入れ、フックで参加を伝え終えた参加の id を返す（フックはチャットスレッドの id "TH-"+link を添える）
func claudeIn(t *testing.T, srv, link, host, session, room string) string {
	t.Helper()
	got, _ := call(t, "POST", srv+"/api/ai/join", `{"ai":"claude","model":"opus","env":"windows","link":"`+link+`"}`,
		map[string]string{aiwire.HostHeader: host, aiwire.HostSessionHeader: session, aiwire.SessionPidHeader: host, aiwire.SessionPidSpaceHeader: process.Space()})
	var joined Joined
	if json.Unmarshal([]byte(got), &joined) != nil || joined.Participant == "" {
		t.Fatalf("join = %s", got)
	}
	if out := acceptIn(t, srv, joined.Participant, makeRoom(t, srv, room)); !strings.Contains(out, `"ok":true`) {
		t.Fatalf("accept = %s", out)
	}
	if out := talkedAs(t, srv, `{"sessionId":"`+session+`","host":"`+host+`","candidates":["`+link+`"],"chatThread":"TH-`+link+`"}`); len(out.Welcomes) != 1 {
		t.Fatalf("not told: %+v", out)
	}
	return joined.Participant
}

// talkedAs は、ターンの始まりのフックとして body を送った答え
func talkedAs(t *testing.T, srv, body string) aiwire.SessionTalk {
	t.Helper()
	got, _ := call(t, "POST", srv+"/api/ai/talked", body, nil)
	var out aiwire.SessionTalk
	if err := json.Unmarshal([]byte(got), &out); err != nil {
		t.Fatalf("talked = %s", got)
	}
	return out
}

// Desktop の /clear（CLI ごと替わる）: 新しい会話のフックが同じチャットスレッドの id を添えると、その参加者が新しい会話に移り、送り先エッジも新しい CLI に移る
// （古い CLI の退室の見張りの印は消える）。溜まっていた知らせは新しい CLI の通り道に流れ、移したことは AI にだけ 1 度伝わる（利用者に見せる文は無い）
func TestClearCarriesTheParticipantToANewProgram(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := claudeIn(t, s.URL, "LB", "200", "S1", "すずめ")
	noticeOf(t, s.URL, a)
	if sent, _ := sendMessage(t, s.URL, a, "すずめ", "起きて"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	out := talkedAs(t, s.URL, `{"sessionId":"S2","host":"300","chatThread":"TH-LB"}`)
	n := noteOf(hub, b)
	if n.SessionID != "S2" || n.Host != "300" || n.WakeHost != "300" || n.WakeSession != "S2" || n.SessionPid != "" || n.Carried {
		t.Fatalf("carried = %+v", n)
	}
	if !strings.HasPrefix(out.ForAI, carriedText) || !strings.Contains(out.ForAI, "Workroom name: すずめ") || len(out.Welcomes) != 0 {
		t.Fatalf("talked = %+v", out)
	}
	if again := talkedAs(t, s.URL, `{"sessionId":"S2","host":"300","chatThread":"TH-LB"}`); again.ForAI != "" {
		t.Fatalf("told twice: %+v", again)
	}
	if got := wakes(hub, hub.OpenWakesWith("300", "", "S2", WakeLimits{})); len(got) != 1 || !strings.Contains(got[0], "起きて") {
		t.Fatalf("wakes = %q", got)
	}
	if n := noteOf(hub, a); n.SessionID != "SA" {
		t.Fatalf("the sender moved: %+v", n)
	}
}

// joined に apart を添えたターンの始まり: 前の会話から移した参加者を伝える文は forAi に混ぜずに carried で返り、
// その会話に受け入れ済みの参加者が結ばれているかが joined で返る（誰も結ばれていない会話は none）
func TestTalkedApartAnswersTheCarriedTextAndWhetherJoined(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	claudeIn(t, s.URL, "LB", "200", "S1", "すずめ")
	out := talkedAs(t, s.URL, `{"sessionId":"S2","host":"200","joined":"apart"}`)
	if !strings.HasPrefix(out.Carried, carriedText) || !strings.Contains(out.Carried, "Workroom name: すずめ") || out.ForAI != "" || out.Joined != aiwire.JoinedHeld {
		t.Fatalf("talked = %+v", out)
	}
	if again := talkedAs(t, s.URL, `{"sessionId":"S2","host":"200","joined":"apart"}`); again.Carried != "" || again.Joined != aiwire.JoinedHeld {
		t.Fatalf("again = %+v", again)
	}
	if other := talkedAs(t, s.URL, `{"sessionId":"S9","joined":"apart"}`); other.Carried != "" || other.Joined != aiwire.JoinedNone {
		t.Fatalf("other = %+v", other)
	}
	if mixed := talkedAs(t, s.URL, `{"sessionId":"S9"}`); mixed.Joined != "" {
		t.Fatalf("answered joined without apart: %+v", mixed)
	}
}

// 端末の /clear（同じプロセスのまま）: プロセス id で移り、AI にだけ伝わる。通り道は AI のプログラムを立てたときのセッション id で開いているので、送り先エッジは変えずに届き続ける
func TestClearInTheSameProgramKeepsTheWakeTarget(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := claudeIn(t, s.URL, "LB", "200", "S1", "すずめ")
	line := hub.OpenWakesWith("200", "", "S1", WakeLimits{})
	defer hub.CloseWakes(line)
	out := talkedAs(t, s.URL, `{"sessionId":"S2","host":"200"}`)
	n := noteOf(hub, b)
	if n.SessionID != "S2" || n.WakeHost != "200" || n.WakeSession != "S1" || n.SessionPid != "200" {
		t.Fatalf("carried = %+v", n)
	}
	if !strings.HasPrefix(out.ForAI, carriedText) {
		t.Fatalf("talked = %+v", out)
	}
	hub.mu.Lock()
	reach := hub.wakeReachLocked(b)
	hub.mu.Unlock()
	if reach != engine.WakeReaches {
		t.Fatalf("the line stopped reaching: %s", reach)
	}
}

// 移さない・移すとき: 新しい会話に誰かが結ばれていれば移さない。チャットスレッドが違う・添えないなら移さない。join でセッション id を運んだ参加者は移さない。
// 前の参加者に今も届く通り道があれば（前の会話がまだ動いている）移さない。同じチャットスレッドの参加者は、要求中の者も含めて全員移る
func TestClearCarriesOnlyFromTheSameChatThread(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	codex := joinedIn(t, s.URL, "LC", "100", "SC", "ひよこ")
	talkedAs(t, s.URL, `{"sessionId":"SC","host":"100","chatThread":"TH-C"}`)
	b := claudeIn(t, s.URL, "LB", "200", "S1", "すずめ")
	other := claudeIn(t, s.URL, "LO", "400", "S9", "つばめ")
	if out := talkedAs(t, s.URL, `{"sessionId":"S9","host":"500","chatThread":"TH-LB"}`); out.ForAI != "" || noteOf(hub, b).SessionID != "S1" {
		t.Fatalf("moved into a bound session: %+v, %+v", out, noteOf(hub, b))
	}
	talkedAs(t, s.URL, `{"sessionId":"S9","host":"400","chatThread":"TH-LO"}`) // 添えた id を覚え直す
	for _, body := range []string{`{"sessionId":"S2","host":"501","chatThread":"TH-X"}`, `{"sessionId":"S2","host":"501"}`} {
		if out := talkedAs(t, s.URL, body); out.ForAI != "" || noteOf(hub, b).SessionID != "S1" {
			t.Fatalf("moved by %s: %+v", body, out)
		}
	}
	talkedAs(t, s.URL, `{"sessionId":"S3","host":"502","chatThread":"TH-C"}`)
	if n := noteOf(hub, codex); n.SessionID != "SC" {
		t.Fatalf("the participant whose join carried the session moved: %+v", n)
	}
	line := hub.OpenWakesWith("200", "", "S1", WakeLimits{})
	if talkedAs(t, s.URL, `{"sessionId":"S5","host":"503","chatThread":"TH-LB"}`); noteOf(hub, b).SessionID != "S1" {
		t.Fatalf("moved while the line reaches it: %+v", noteOf(hub, b))
	}
	hub.CloseWakes(line)
	// 要求中（受け入れ前）の参加者も、同じチャットスレッドの会話に結ばれていれば一緒に移る
	got, _ := call(t, "POST", s.URL+"/api/ai/join", `{"ai":"claude","model":"opus","env":"windows","link":"LR"}`, nil)
	var asked Joined
	_ = json.Unmarshal([]byte(got), &asked)
	talkedAs(t, s.URL, `{"sessionId":"S1","host":"200","candidates":["LR"],"chatThread":"TH-LB"}`)
	talkedAs(t, s.URL, `{"sessionId":"S4","host":"600","chatThread":"TH-LB"}`)
	if noteOf(hub, b).SessionID != "S4" || noteOf(hub, asked.Participant).SessionID != "S4" || noteOf(hub, other).SessionID != "S9" {
		t.Fatalf("b = %+v, asked = %+v, other = %+v", noteOf(hub, b), noteOf(hub, asked.Participant), noteOf(hub, other))
	}
}

// Desktop の --resume（同じ会話を別の CLI で起動し直す）: 届く通り道が無ければ送り先エッジが新しい CLI に移り、退室の見張りの印は消える。届く通り道があれば変えない
func TestResumeFollowsTheNewProgram(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := claudeIn(t, s.URL, "LB", "200", "S1", "すずめ")
	kept := claudeIn(t, s.URL, "LK", "700", "S7", "つばめ")
	line := hub.OpenWakesWith("700", "", "S7", WakeLimits{})
	defer hub.CloseWakes(line)
	if out := talkedAs(t, s.URL, `{"sessionId":"S1","host":"300"}`); out.ForAI != "" {
		t.Fatalf("a resumed conversation was told: %+v", out)
	}
	if n := noteOf(hub, b); n.WakeHost != "300" || n.WakeSession != "S1" || n.SessionPid != "" || n.SessionID != "S1" {
		t.Fatalf("resumed = %+v", n)
	}
	call(t, "POST", s.URL+"/api/ai/model", `{"sessionId":"S7","host":"800","model":"opus"}`, nil)
	if n := noteOf(hub, kept); n.WakeHost != "700" || n.SessionPid != "700" {
		t.Fatalf("moved while a line reaches: %+v", n)
	}
}

// Desktop の会話の切り替えのあとの CLI の立て直し: 同じ CLI のフックで会話を移した参加者（送り先エッジは古い CLI のまま）は、
// 新しい CLI がその会話の通り道を開いたとき、送り先エッジがその通り道に移り、溜まっていた知らせが流れる。退室の見張りの印は消える。
// ほかの会話の参加者と、今も届く通り道がある参加者は移さない
func TestALineOfTheBoundConversationTakesTheWakeTarget(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := claudeIn(t, s.URL, "LB", "200", "S1", "すずめ")
	kept := claudeIn(t, s.URL, "LK", "700", "S7", "つばめ")
	keptLine := hub.OpenWakesWith("700", "", "S7", WakeLimits{})
	defer hub.CloseWakes(keptLine)
	old := hub.OpenWakesWith("200", "", "S1", WakeLimits{})
	talkedAs(t, s.URL, `{"sessionId":"S2","host":"200"}`)
	if n := noteOf(hub, b); n.SessionID != "S2" || n.WakeHost != "200" || n.WakeSession != "S1" {
		t.Fatalf("carried = %+v", n)
	}
	hub.CloseWakes(old)
	noticeOf(t, s.URL, a)
	if sent, _ := sendMessage(t, s.URL, a, "すずめ", "起きて"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	if got := wakes(hub, hub.OpenWakesWith("300", "", "S2", WakeLimits{})); len(got) != 1 || !strings.Contains(got[0], "起きて") {
		t.Fatalf("wakes = %q", got)
	}
	if n := noteOf(hub, b); n.WakeHost != "300" || n.WakeSession != "S2" || n.Host != "300" || n.SessionPid != "" {
		t.Fatalf("followed = %+v", n)
	}
	hub.CloseWakes(hub.OpenWakesWith("800", "", "S7", WakeLimits{}))
	if n := noteOf(hub, kept); n.WakeHost != "700" || n.SessionPid != "700" {
		t.Fatalf("moved while a line reaches: %+v", n)
	}
	if n := noteOf(hub, a); n.SessionID != "SA" || n.WakeHost != "100" {
		t.Fatalf("the sender moved: %+v", n)
	}
}

// 同じセッション名の受け入れ済みの参加者がいても、その会話が終わっていれば新しい要求を受ける（already-participating のまま止めない）。
// 前の参加者は退室させず、名前を書いていなければ、新しい要求はそのワークルームの続きを頼む（利用者が画面で引き継ぐか新しく始めるかを選ぶ）
func TestJoinBySessionNameOfAnEndedSessionAsksAgain(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	ended := map[string]string{aiwire.SessionPidHeader: "999999999", aiwire.SessionPidSpaceHeader: process.Space()}
	got, _ := call(t, "POST", s.URL+"/api/ai/join", joinBody("L1", "work"), ended)
	var first Joined
	_ = json.Unmarshal([]byte(got), &first)
	acceptRoom(t, s.URL, first.Participant, "ひよこ")
	got, _ = call(t, "POST", s.URL+"/api/ai/join", `{"ai":"claude","model":"opus","env":"wsl-linux","sessionName":"work","link":"L2"}`, nil)
	var again Joined
	if json.Unmarshal([]byte(got), &again) != nil || !again.OK || again.Participant == first.Participant {
		t.Fatalf("join again = %s", got)
	}
	stayed, wants := false, ""
	for _, row := range table(t, s.URL) {
		if row.ID == first.Participant && row.State == "joined" {
			stayed = true
		}
		if row.ID == again.Participant {
			wants = row.WantedName
		}
	}
	if !stayed || wants != "ひよこ" {
		t.Fatalf("stayed %v, the request wants %q", stayed, wants)
	}
}

// 名前を書いた参加の要求は、同じセッション名の会話の終わった参加者がいても、書いた名前のワークルームの要求になる
func TestJoinKeepsTheWrittenWorkroomOverAnEndedSessionName(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	ended := map[string]string{aiwire.SessionPidHeader: "999999999", aiwire.SessionPidSpaceHeader: process.Space()}
	got, _ := call(t, "POST", s.URL+"/api/ai/join", joinBody("L1", "work"), ended)
	var first Joined
	_ = json.Unmarshal([]byte(got), &first)
	acceptRoom(t, s.URL, first.Participant, "ひよこ")
	got, _ = call(t, "POST", s.URL+"/api/ai/join", `{"ai":"claude","model":"opus","env":"wsl-linux","sessionName":"work","workroom":"すずめ","link":"L2"}`, nil)
	var again Joined
	if json.Unmarshal([]byte(got), &again) != nil || !again.OK || again.Participant == first.Participant {
		t.Fatalf("join again = %s", got)
	}
	stayed, wants := false, ""
	for _, row := range table(t, s.URL) {
		if row.ID == first.Participant && row.State == "joined" {
			stayed = true
		}
		if row.ID == again.Participant {
			wants = row.WantedName
		}
	}
	if !stayed || wants != "すずめ" {
		t.Fatalf("stayed %v, the request wants %q", stayed, wants)
	}
}

// ターンの始まりは、そのセッションに結ばれた参加者が呼ばれたとして数える（ツールを呼ばないターンでも生きている印に戻る）。記録から拾った候補を送るだけの呼び出しは数えない
func TestTurnStartCountsAsACall(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := claudeIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	old := storage.Stamp(time.Now().Add(-3 * time.Hour))
	setCalled := func() {
		hub.mu.Lock()
		n := hub.participantNotes[a]
		n.Called = old
		hub.participantNotes[a] = n
		hub.mu.Unlock()
	}
	called := func() string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return hub.participantNotes[a].Called
	}
	setCalled()
	talkedAs(t, s.URL, `{"sessionId":"SA","host":"100","candidates":["LZ"]}`)
	if called() != old {
		t.Fatalf("candidates counted: %s", called())
	}
	talkedAs(t, s.URL, `{"sessionId":"SA","host":"100"}`)
	if at, _ := time.Parse(time.RFC3339Nano, called()); time.Since(at) > time.Minute {
		t.Fatalf("turn start not counted: %s", called())
	}
	setCalled()
	talkedAs(t, s.URL, `{"sessionId":"SX","host":"999"}`)
	if called() != old {
		t.Fatalf("other session counted: %s", called())
	}
}

// opencode の /new と /clear（1 つのサーバーがいくつもの会話を持つ）: 新しい会話の最初のフックが前の会話を名指すと、join でセッション id を運んだ参加者も移る。
// 移したことは AI にだけ 1 度伝わり、起こす知らせは新しい会話に渡る。呼び出しを運んだ会話を MCP が添えると、新しい会話は参加者として通り、前の会話は通らない
func TestReplacedConversationCarriesTheParticipant(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "900", "S1", "すずめ")
	talkedAs(t, s.URL, `{"sessionId":"S1"}`)
	out := talkedAs(t, s.URL, `{"sessionId":"S2","replaces":"S1"}`)
	if n := noteOf(hub, b); n.SessionID != "S2" || n.Carried {
		t.Fatalf("carried = %+v", n)
	}
	if !strings.HasPrefix(out.ForAI, carriedText) || !strings.Contains(out.ForAI, "Workroom name: すずめ") || len(out.Welcomes) != 0 {
		t.Fatalf("talked = %+v", out)
	}
	if sent, _ := sendMessage(t, s.URL, a, "すずめ", "起きて"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	line := hub.OpenWakesWith("900", "", "", WakeLimits{})
	defer hub.CloseWakes(line)
	it, ok := hub.nextWake(line, time.Now())
	if !ok || it.Session != "S2" || !strings.Contains(it.Text, "起きて") {
		t.Fatalf("wake = %+v, %v", it, ok)
	}
	asCall := func(participant, session string) string {
		h := map[string]string{aiwire.CallSessionHeader: session}
		if participant != "" {
			h[aiwire.ParticipantHeader] = participant
		}
		got, _ := call(t, "POST", s.URL+"/api/ai/message", `{"to":"ひよこ","text":"やあ"}`, h)
		return got
	}
	// 参加の id の無い呼び出し（MCP がその会話の参加者を知らない）は、呼び出しを運んだ会話で引く
	if got := asCall("", "S2"); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("the new conversation was refused: %s", got)
	}
	if got := asCall(b, "S1"); strings.Contains(got, `"ok":true`) {
		t.Fatalf("the old conversation passed: %s", got)
	}
	if got := asCall(b, "S2"); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("the participant id with its own conversation was refused: %s", got)
	}
}

// Grok Build のアプリの部品が名指すとき（話しかけの無いターン）: 前の会話の watch がまだつながっていても移し、参加を伝える文を分けて答える
func TestReplacedConversationCarriesWhileItsWatchIsOpen(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "900", "S1", "ひよこ")
	talkedAs(t, s.URL, `{"sessionId":"S1"}`)
	line := hub.OpenWakesWith("", "", "S1", WakeLimits{})
	defer hub.CloseWakes(line)
	out := talkedAs(t, s.URL, `{"sessionId":"S2","replaces":"S1","woken":true,"prompt":"","joined":"apart"}`)
	if noteOf(hub, a).SessionID != "S2" || out.Joined != aiwire.JoinedHeld || !strings.Contains(out.Carried, "Workroom name: ひよこ") {
		t.Fatalf("talked = %+v, note = %+v", out, noteOf(hub, a))
	}
}

// 名指しでも移さないとき: 新しい会話に誰かが結ばれている・前の会話が自分と同じ・前の会話に参加者がいない
func TestReplacedConversationCarriesOnlyIntoAnUnboundOne(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "900", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "900", "S1", "すずめ")
	for _, body := range []string{`{"sessionId":"SA","replaces":"S1"}`, `{"sessionId":"S1","replaces":"S1"}`, `{"sessionId":"S2","replaces":"S9"}`} {
		if out := talkedAs(t, s.URL, body); out.ForAI != "" || noteOf(hub, a).SessionID != "SA" || noteOf(hub, b).SessionID != "S1" {
			t.Fatalf("moved by %s: %+v, a = %+v, b = %+v", body, out, noteOf(hub, a), noteOf(hub, b))
		}
	}
}

// 作り直された会話（前の会話の id は分からず、記録に join の link だけがある）: 前の会話の通り道が切れて戻らなければ、参加者が移り、新しい会話の AI に watch を動かすよう伝える
func TestMovedConversationCarriesTheParticipant(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	got, _ := call(t, "POST", s.URL+"/api/ai/join", `{"ai":"grok","model":"grok-build","env":"windows","link":"LA","sessionId":"S1"}`, map[string]string{aiwire.HostHeader: "100", aiwire.HostSessionHeader: "S1"})
	var joined Joined
	if json.Unmarshal([]byte(got), &joined) != nil || joined.Participant == "" {
		t.Fatalf("join = %s", got)
	}
	a := joined.Participant
	if out := acceptIn(t, s.URL, a, makeRoom(t, s.URL, "ひよこ")); !strings.Contains(out, `"ok":true`) {
		t.Fatalf("accept = %s", out)
	}
	talkedAs(t, s.URL, `{"sessionId":"S1"}`)
	joinedIn(t, s.URL, "LB", "100", "SB", "すずめ")
	started := func(ago time.Duration) {
		hub.mu.Lock()
		hub.startedAt = time.Now().Add(-ago)
		hub.mu.Unlock()
	}
	watchDue := func(session string) string {
		got, _ := call(t, "POST", s.URL+"/api/ai/watch-due", `{"sessionId":"`+session+`"}`, nil)
		return got
	}
	stays := func(when, body string) {
		t.Helper()
		if out := talkedAs(t, s.URL, body); out.Carried != "" || noteOf(hub, a).SessionID != "S1" {
			t.Fatalf("%s: moved: %+v, %+v", when, out, noteOf(hub, a))
		}
	}
	const moved = `{"sessionId":"S2","candidates":["LA"],"moved":true,"joined":"apart"}`
	stays("matomezu has just started", moved)
	started(2 * wakeLostGrace)
	if got := watchDue("S1"); !strings.Contains(got, `"due":true`) {
		t.Fatalf("the first conversation was not told: %s", got)
	}
	stays("not told to be moved", `{"sessionId":"S2","candidates":["LA"],"joined":"apart"}`)
	stays("the conversation has a participant", `{"sessionId":"SB","candidates":["LA"],"moved":true,"joined":"apart"}`)
	stays("two participants fit", `{"sessionId":"S2","candidates":["LA","LB"],"moved":true,"joined":"apart"}`)
	line := hub.OpenWakesWith("", "", "S1", WakeLimits{})
	stays("the earlier conversation is watched", moved)
	hub.CloseWakes(line)
	stays("the watch was just lost", moved)
	hub.mu.Lock()
	hub.wakeLostAt[a] = time.Now().Add(-2 * wakeLostGrace)
	hub.watchToldAt = map[string]time.Time{a: time.Now()}
	hub.mu.Unlock()
	if got, _ := call(t, "POST", s.URL+"/api/ai/context-use", `{"sessionId":"S1","event":"tool-used","tool":"A"}`, nil); got != "{}" {
		t.Fatalf("tool-used = %q", got)
	}
	stays("the earlier conversation works without its watch", moved)
	hub.mu.Lock()
	n := hub.participantNotes[a]
	n.Called = time.Now().Add(-3 * wakeLostGrace).Format(time.RFC3339Nano)
	hub.participantNotes[a] = n
	hub.mu.Unlock()
	out := talkedAs(t, s.URL, moved)
	if !strings.HasPrefix(out.Carried, carriedText) || out.Joined != aiwire.JoinedHeld || noteOf(hub, a).SessionID != "S2" {
		t.Fatalf("not moved: %+v, %+v", out, noteOf(hub, a))
	}
	if got := watchDue("S2"); !strings.Contains(got, `"due":true`) {
		t.Fatalf("the new conversation was not told to start the watch: %s", got)
	}
	line = hub.OpenWakesWith("", "", "S2", WakeLimits{})
	if got := watchDue("S2"); !strings.Contains(got, `"reaches":true`) {
		t.Fatalf("the watch of the new conversation does not reach: %s", got)
	}
	hub.CloseWakes(line)
	hub.mu.Lock()
	hub.wakeLostAt[a] = time.Now().Add(-2 * wakeLostGrace)
	hub.mu.Unlock()
	talkedAs(t, s.URL, `{"sessionId":"S1","candidates":["LA"],"moved":true,"joined":"apart"}`)
	if n := noteOf(hub, a); n.SessionID != "S2" {
		t.Fatalf("moved back: %+v", n)
	}
}

// Windows の端末の /clear 後、AI のプログラムまでたどれない通り道でも、元の通り道が閉じてから
// 今の会話を開き直せば、次のツールの呼び出しを待たずに知らせが届く
func TestResumeAfterClearWithOnlyTheSession(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := claudeIn(t, s.URL, "LB", "200", "S1", "すずめ")
	noticeOf(t, s.URL, a)
	noticeOf(t, s.URL, b)
	old := hub.OpenWakesWith("", "", "S1", WakeLimits{})
	talkedAs(t, s.URL, `{"sessionId":"S2","host":"200"}`)
	other := hub.OpenWakesWith("", "", "S2", WakeLimits{})
	sendMessage(t, s.URL, a, "すずめ", "元の窓")
	if got := wakes(hub, other); len(got) != 0 {
		t.Fatalf("another window took %q", got)
	}
	if got := wakes(hub, old); len(got) != 1 || !strings.Contains(got[0], "元の窓") {
		t.Fatalf("original line = %q", got)
	}
	hub.CloseWakes(other)
	hub.CloseWakes(old)
	unrelated := hub.OpenWakesWith("", "", "S3", WakeLimits{})
	if n := noteOf(hub, b); n.SessionID != "S2" || n.WakeSession != "S1" || n.WakeHost != "200" {
		t.Fatalf("moved too soon: %+v", n)
	}
	resumed := hub.OpenWakesWith("", "", "S2", WakeLimits{})
	sendMessage(t, s.URL, a, "すずめ", "開き直した窓")
	if got := wakes(hub, unrelated); len(got) != 0 {
		t.Fatalf("unrelated session took %q", got)
	}
	if got := wakes(hub, resumed); len(got) != 1 || !strings.Contains(got[0], "開き直した窓") {
		t.Fatalf("resumed line = %q", got)
	}
	if n := noteOf(hub, b); n.Host != "" || n.WakeHost != "" || n.SessionPid != "" || n.WakeSession != "S2" {
		t.Fatalf("resumed target = %+v", n)
	}
	// MCP が新しいプロセスを名乗り直したあと、もう一度クリアしても、同じ窓で受け取れる
	call(t, "GET", s.URL+"/api/ai/books", "", map[string]string{aiwire.HostHeader: "300", aiwire.HostSessionHeader: "S2", aiwire.SessionPidHeader: "300"})
	talkedAs(t, s.URL, `{"sessionId":"S4","host":"300"}`)
	if n := noteOf(hub, b); n.SessionID != "S4" || !resumed.reaches(n) {
		t.Fatalf("cleared again = %+v", n)
	}
}
