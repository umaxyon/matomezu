package server

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// pairedReceiverWorlds は、ペアリングした 2 つのホスト（a・b）の両方に ex16 を足して有効にし、b のワークルーム「s2」に AI（ホスト 200）を入れた状態。
// a の窓が送る 1 通を数えるかぞえの id と、b の参加者の id
func pairedReceiverWorlds(t *testing.T) (a, b *Hub, aURL, bURL, tallyID, s2 string) {
	t.Helper()
	as, bs, a, b := pairedWorlds(t)
	for _, h := range []*Hub{a, b} {
		if _, err := h.addFromDir("../../test/added-plugins/ex16"); err != nil {
			t.Fatal(err)
		}
		if out, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":["ex16"]}}`), nil)); err != nil || !out.OK {
			t.Fatalf("enable ex16 = %+v, %v", out, err)
		}
	}
	s2 = joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	if out, err := a.Perform(fromWindow(`[]`, "")); err != nil || !out.OK {
		t.Fatalf("make a tally = %+v, %v", out, err)
	}
	return a, b, as.URL, bs.URL, tallies(a)[0], s2
}

// ほかのホストへの matomezu ペイロード: 送ったバルクは運び終わるのを待たずに答え、運べなかった 1 通は送ったホストで届かなかった結果の先を行う（理由は決めた物だけ）
func TestPayloadsAcrossHosts(t *testing.T) {
	t.Parallel()
	a, b, aURL, bURL, id, s2 := pairedReceiverWorlds(t)
	la, lb := aliasIn(t, b), aliasIn(t, a)
	bID := b.selfHostID()
	// pendingOn は、b の承認待ちのうち本文が body の物
	pendingOn := func(body string) (PendingMessage, bool) {
		b.mu.Lock()
		defer b.mu.Unlock()
		for _, p := range b.pendingListHeld() {
			if p.Body == body {
				return p, true
			}
		}
		return PendingMessage{}, false
	}
	// approve は、b の承認待ちのうち本文が body の物を待ち、それまで s2 に何も届いていない事を確かめて承認し、承認した物と、s2 に届いた行を返す
	approve := func(name, body string) (PendingMessage, []string) {
		t.Helper()
		var p PendingMessage
		waitFor(t, name, func() bool { var ok bool; p, ok = pendingOn(body); return ok })
		if got := wakes(b, b.OpenWakesWith("200", "", "", WakeLimits{})); len(got) != 0 {
			t.Fatalf("%s: wakes before the approval = %q", name, got)
		}
		if !b.ApprovePending(p.ID) {
			t.Fatalf("%s: not pending", name)
		}
		return p, wakes(b, b.OpenWakesWith("200", "", "", WakeLimits{}))
	}
	undelivered := fmt.Sprintf(`"undelivered":{"receiver":"ex16:tally-undelivered","on":%q}`, id)
	cases := []struct {
		name     string
		payloads string
		ok       bool
		wakes    []string // 承認したあと、b の参加者 s2 に届く行
		log      string   // a のかぞえに残る、届かなかった結果
		pending  string   // b で承認待ちになる本文（利用者から届いた 1 通も、送り手のホストの requests が ask-user なら承認待ちになり、送り手のワークルームは無い）
	}{
		{name: "the user's payload to a workroom on the other host",
			payloads: fmt.Sprintf(`[{"to":{"workroom":"s2","hostId":%q},"text":"やあ"}]`, bID), ok: true,
			wakes: []string{`matomezu from the user on host "` + la + `" ` + aiwire.AsUserMark + `: "やあ"`}, pending: "やあ"},
		{name: "nobody is in the workroom on the other host",
			payloads: fmt.Sprintf(`[{"to":{"workroom":"だれもいない","hostId":%q},"id":"w1","text":"t",%s}]`, bID, undelivered), ok: true,
			log: "undelivered:w1:no-recipient"},
		{name: "no paired host has the id, with undelivered",
			payloads: fmt.Sprintf(`[{"to":{"workroom":"s2","hostId":"nohost"},"id":"w2","text":"t",%s}]`, undelivered), ok: true,
			log: "undelivered:w2:refused"},
		{name: "no paired host has the id, without undelivered",
			payloads: `[{"to":{"workroom":"s2","hostId":"nohost"},"text":"t"}]`},
		// host にホストエイリアスを書けば、常駐が書き込みのときにホスト id に引く。引けなければ、届かなかった結果の先を書いていても断る
		{name: "the payload names the host by its alias",
			payloads: fmt.Sprintf(`[{"to":{"workroom":"s2","host":%q},"text":"エイリアスで"}]`, lb), ok: true,
			wakes: []string{`matomezu from the user on host "` + la + `" ` + aiwire.AsUserMark + `: "エイリアスで"`}, pending: "エイリアスで"},
		{name: "a receiver on the other host named by its alias",
			payloads: fmt.Sprintf(`[{"to":{"receiver":"ex16:tally-receive","host":%q},"id":"w5","args":{"n":1,"next":[]},%s}]`, lb, undelivered), ok: true,
			log: "undelivered:w5:not-accepted"},
		{name: "no paired host has the alias, with undelivered",
			payloads: fmt.Sprintf(`[{"to":{"workroom":"s2","host":"nohost"},"id":"w3","text":"t",%s}]`, undelivered)},
		// ほかのホストのワークルーム宛ての文が、そのホストの受ける上限を超えれば、書く前に断る（届かなかった結果の先を書いていれば、その先を行う）
		{name: "the text is too long for the other host, without undelivered",
			payloads: fmt.Sprintf(`[{"to":{"workroom":"s2","hostId":%q},"text":%q}]`, bID, strings.Repeat("あ", aiwire.MessageTextMax+1))},
		{name: "the text is too long for the other host, with undelivered",
			payloads: fmt.Sprintf(`[{"to":{"workroom":"s2","hostId":%q},"id":"w4","text":%q,%s}]`, bID, strings.Repeat("あ", aiwire.MessageTextMax+1), undelivered), ok: true,
			log: "undelivered:w4:refused"},
	}
	for _, c := range cases {
		out, err := a.Perform(fromWindow(c.payloads, id))
		if err != nil || out.OK != c.ok {
			t.Fatalf("%s: performed = %+v, %v", c.name, out, err)
		}
		if c.wakes != nil {
			p, got := approve(c.name, c.pending)
			if !slices.Equal(got, c.wakes) || p.Receiver != s2 || p.SenderRoom != "" || p.SenderHostName != la {
				t.Fatalf("%s: wakes = %q, pending = %+v", c.name, got, p)
			}
		}
		if c.log != "" {
			waitFor(t, c.name, func() bool { _, log := tally(t, a, id); return slices.Contains(log, c.log) })
		}
	}
	// AI が送り手なら、行の頭は AI の形で、AI ラリーは送り手の AI から数える
	s1 := joinedIn(t, aURL, "LA", "100", "SA", "s1")
	byAI := fromWindow(fmt.Sprintf(`[{"to":{"workroom":"s2","hostId":%q},"text":"AIから"}]`, bID), id)
	byAI.Client, byAI.By, byAI.Participant = "", "ai", s1
	if out, err := a.Perform(byAI); err != nil || !out.OK {
		t.Fatalf("by AI = %+v, %v", out, err)
	}
	// AI が送り手で、届かなかった結果の先を書いていない 1 通が届かなければ、その AI に常駐メッセージで知らせる
	lost := fromWindow(fmt.Sprintf(`[{"to":{"workroom":"だれもいない","hostId":%q},"text":"t"}]`, bID), id)
	lost.Client, lost.By, lost.Participant = "", "ai", s1
	if out, err := a.Perform(lost); err != nil || !out.OK {
		t.Fatalf("lost = %+v, %v", out, err)
	}
	var told []string
	waitFor(t, "the AI is told", func() bool {
		told = append(told, wakes(a, a.OpenWakesWith("100", "", "", WakeLimits{}))...)
		return len(told) > 0
	})
	if len(told) != 1 || !strings.HasPrefix(told[0], `matomezu: "the payload you sent to the workroom だれもいない on host `+aliasIn(t, a)+` was not delivered (no-recipient: `) {
		t.Fatalf("told = %q", told)
	}
	waitFor(t, "from the AI", func() bool { _, ok := pendingOn("AIから"); return ok })
	b.mu.Lock()
	rallied := b.rallies[rallyKey{fromHost: a.selfHostID(), fromRoom: "s1", to: s2}]
	b.mu.Unlock()
	_, fromAI := approve("from the AI", "AIから")
	if !slices.Equal(fromAI, []string{`matomezu from AI "s1" on host "` + la + `" ` + aiwire.AsUserMark + `: "AIから"` + messageWorkflow}) || rallied != 1 {
		t.Fatalf("from the AI = %q, rallied %d", fromAI, rallied)
	}
	// レシーバー宛て: 受ける側の利用者が受けるにするまでは not-accepted。受けるにすると、そのペアリングしたホストをアクターにしてレシーバーを行い、
	// その run が返したワークルーム宛ては、そのホストの利用者から届いた物になる。ほかのホストへは送らない
	if out, err := b.Perform(fromWindow(`[]`, "")); err != nil || !out.OK {
		t.Fatalf("make a tally on b = %+v, %v", out, err)
	}
	bTally := tallies(b)[0]
	aID := a.selfHostID()
	toB := func(id string, n int, next string) string {
		return fmt.Sprintf(`[{"to":{"receiver":"ex16:tally-receive","on":%q,"hostId":%q},"id":%q,"args":{"n":%d,"next":%s},%s}]`, bTally, bID, id, n, next, undelivered)
	}
	if out, err := a.Perform(fromWindow(toB("r1", 1, `[]`), id)); err != nil || !out.OK {
		t.Fatalf("r1 = %+v, %v", out, err)
	}
	waitFor(t, "r1 not accepted", func() bool { _, log := tally(t, a, id); return slices.Contains(log, "undelivered:r1:not-accepted") })
	rec := b.pairedHostRecords()[0]
	if out, err := b.Perform(performOne("@matomezu/network:paired-host-receiver-payloads-set", json.RawMessage(`{"receiverPayloads":"accepted"}`), &engine.On{Record: rec.ID})); err != nil || !out.OK {
		t.Fatalf("receiver-payloads-set = %+v, %v", out, err)
	}
	waitFor(t, "b takes them", func() bool {
		r, _, _ := b.entrance.Load().peers.pairedRecord(aID)
		return r.ReceiverPayloads == receiverPayloadsAccepted
	})
	for _, c := range []struct {
		id, next, aLog, bLog, wake string
		n                          int
	}{
		{id: "r2", n: 2, next: `[]`, bLog: "user::r2:@" + aID},
		{id: "r3", n: -1, next: `[]`, aLog: "undelivered:r3:refused"},
		{id: "r4", n: 1, next: `[{"to":{"workroom":"s2"},"text":"届いた"}]`, bLog: "user::r4:@" + aID, wake: `matomezu from the user on host "` + la + `" ` + aiwire.AsUserMark + `: "届いた"`},
		{id: "r5", n: 1, next: fmt.Sprintf(`[{"to":{"workroom":"s1","hostId":%q},"text":"返す"}]`, aID), aLog: "undelivered:r5:refused"},
	} {
		if out, err := a.Perform(fromWindow(toB(c.id, c.n, c.next), id)); err != nil || !out.OK {
			t.Fatalf("%s = %+v, %v", c.id, out, err)
		}
		if c.aLog != "" {
			waitFor(t, c.id, func() bool { _, log := tally(t, a, id); return slices.Contains(log, c.aLog) })
		}
		if c.bLog != "" {
			waitFor(t, c.id, func() bool { _, log := tally(t, b, bTally); return slices.Contains(log, c.bLog) })
		}
		if c.wake != "" {
			if p, got := approve(c.id, "届いた"); !slices.Equal(got, []string{c.wake}) || p.SenderHostName != la {
				t.Fatalf("%s: wakes = %q, pending %+v", c.id, got, p)
			}
		}
	}
	if n, _ := tally(t, b, bTally); n != 3 { // r3 と、ほかのホストへ送ろうとした r5 は断られて数えない
		t.Fatalf("b counted %d", n)
	}
	// 同じ封筒が二度届いても（答えが無いときの送り直し）、レシーバーは 1 回だけ行い、前の答えを返す
	dup := Envelope{ID: "d1", From: WorkroomAddress{Host: aID}, To: WorkroomAddress{Host: bID}, Sender: "user", Plugin: "ex16",
		Receiver: &engine.ReceiverDestination{Receiver: "ex16:tally-receive", On: bTally}, Args: json.RawMessage(`{"n":10}`)}
	for range 2 {
		if sent := b.receiveEnvelope(dup); !sent.OK {
			t.Fatalf("dup = %+v", sent)
		}
	}
	if n, _ := tally(t, b, bTally); n != 13 {
		t.Fatalf("b counted %d after the same envelope twice", n)
	}
	// 段数は封筒で引き継ぐ: 上限の段で届いた 1 通のレシーバーが、さらにレシーバーへ送れば hop-limit で断る
	deep := dup
	deep.ID, deep.Hops = "d2", hopLimit
	deep.Args = json.RawMessage(fmt.Sprintf(`{"n":1,"next":[{"to":{"receiver":"ex16:tally-receive","on":%q},"id":"d3","args":{"n":1}}]}`, bTally))
	if sent := b.receiveEnvelope(deep); sent.Reason != reasonHopLimit {
		t.Fatalf("deep = %+v", sent)
	}
	// その run がこのホストの中のレシーバーでリプライを受ける 1 通も承認待ちになり、承認したらリプライできる
	inner := fmt.Sprintf(`[{"to":{"workroom":"s2"},"id":"r6q","text":"中で返して","replyReceiver":{"receiver":"ex16:tally-receive","on":%q}}]`, bTally)
	if out, err := a.Perform(fromWindow(toB("r6", 1, inner), id)); err != nil || !out.OK {
		t.Fatalf("r6 = %+v, %v", out, err)
	}
	approve("r6q", "中で返して")
	body, _ := json.Marshal(map[string]any{"replyTo": "r6q", "args": map[string]int{"n": 1}})
	if answer, _ := call(t, "POST", bURL+"/api/ai/message", string(body), map[string]string{aiwire.ParticipantHeader: s2}); !strings.Contains(answer, `"ok":true`) {
		t.Fatalf("inner reply = %s", answer)
	}
	// リプライ: リプライを受けるレシーバーを書いた 1 通は、受けた AI が 1 回だけ返せ、送ったホストで、返したホストをアクターにしてそのレシーバーを行う（受けるかの設定に関わらない）
	ask := fmt.Sprintf(`[{"to":{"workroom":"s2","hostId":%q},"id":"q1","text":"いくつ？","replyReceiver":{"receiver":"ex16:tally-receive","on":%q}}]`, bID, id)
	if out, err := a.Perform(fromWindow(ask, id)); err != nil || !out.OK {
		t.Fatalf("ask = %+v, %v", out, err)
	}
	_, got := approve("the question", "いくつ？")
	if !slices.Equal(got, []string{`matomezu from the user on host "` + la + `" ` + aiwire.AsUserMark + `: "いくつ？" (replyTo "q1")`}) {
		t.Fatalf("question = %q", got)
	}
	reply := func() MessageSent {
		body, _ := json.Marshal(map[string]any{"replyTo": "q1", "args": map[string]int{"n": 5}})
		answer, _ := call(t, "POST", bURL+"/api/ai/message", string(body), map[string]string{aiwire.ParticipantHeader: s2})
		var sent MessageSent
		if err := json.Unmarshal([]byte(answer), &sent); err != nil {
			t.Fatalf("reply = %s", answer)
		}
		return sent
	}
	if sent := reply(); !sent.OK {
		t.Fatalf("reply = %+v", sent)
	}
	_, log := tally(t, a, id)
	if last := log[len(log)-1]; !strings.HasPrefix(last, "ai:s2:") || !strings.HasSuffix(last, ":q1@"+bID) {
		t.Fatalf("a's log = %q", log)
	}
	if sent := reply(); sent.OK || sent.Reason != "no-reply-wait" {
		t.Fatalf("second reply = %+v", sent)
	}
	// リプライの封筒が二度届いても、リプライを受けるレシーバーは 1 回だけ行う
	ask2 := fmt.Sprintf(`[{"to":{"workroom":"s2","hostId":%q},"id":"q2","text":"もう一つ","replyReceiver":{"receiver":"ex16:tally-receive","on":%q}}]`, bID, id)
	if out, err := a.Perform(fromWindow(ask2, id)); err != nil || !out.OK {
		t.Fatalf("ask2 = %+v, %v", out, err)
	}
	before, _ := tally(t, a, id)
	answer := Envelope{ID: "a1", From: WorkroomAddress{Host: bID, Workroom: "s2"}, To: WorkroomAddress{Host: aID}, InReplyTo: "q2", Sender: "ai", Args: json.RawMessage(`{"n":1}`)}
	for range 2 {
		if sent := a.receiveReply(answer); !sent.OK {
			t.Fatalf("answer = %+v", sent)
		}
	}
	if after, _ := tally(t, a, id); after != before+1 {
		t.Fatalf("a counted %d, then %d", before, after)
	}
	// ほかのホストが行ったレシーバーが、受けたホストの中へ返した 1 通も、承認待ちのまま終わったら、受けたホストで先を行う
	kept := fmt.Sprintf(`[{"to":{"workroom":"s2"},"id":"n1","text":"中で待つ","undelivered":{"receiver":"ex16:tally-undelivered","on":%q}}]`, bTally)
	if out, err := a.Perform(fromWindow(toB("r9", 1, kept), id)); err != nil || !out.OK {
		t.Fatalf("r9 = %+v, %v", out, err)
	}
	waitFor(t, "n1 waits", func() bool { _, ok := pendingOn("中で待つ"); return ok })
	if !b.CancelPending("n1") {
		t.Fatal("n1 is not pending")
	}
	waitFor(t, "n1 cancelled", func() bool { _, log := tally(t, b, bTally); return slices.Contains(log, "undelivered:n1:cancelled") })
	// 承認待ちのまま終わった 1 通（ここではキャンセル）は、届かなかった結果の先を書いていれば、送ったホストでそれを理由 cancelled で行う
	wait := fmt.Sprintf(`[{"to":{"workroom":"s2","hostId":%q},"id":"c1","text":"待つ",%s}]`, bID, undelivered)
	if out, err := a.Perform(fromWindow(wait, id)); err != nil || !out.OK {
		t.Fatalf("c1 = %+v, %v", out, err)
	}
	waitFor(t, "c1 waits", func() bool {
		b.mu.Lock()
		defer b.mu.Unlock()
		return slices.ContainsFunc(b.pendingListHeld(), func(p PendingMessage) bool { return p.ID == "c1" })
	})
	if !b.CancelPending("c1") {
		t.Fatal("c1 is not pending")
	}
	waitFor(t, "c1 cancelled", func() bool { _, log := tally(t, a, id); return slices.Contains(log, "undelivered:c1:cancelled") })
	// 送り先の参加者が抜けたときも同じ
	wait2 := fmt.Sprintf(`[{"to":{"workroom":"s2","hostId":%q},"id":"c2","text":"抜ける前",%s}]`, bID, undelivered)
	if out, err := a.Perform(fromWindow(wait2, id)); err != nil || !out.OK {
		t.Fatalf("c2 = %+v, %v", out, err)
	}
	waitFor(t, "c2 waits", func() bool { _, ok := pendingOn("抜ける前"); return ok })
	if out, err := b.Perform(performOne("@matomezu/base:participant-remove", json.RawMessage(`{}`), &engine.On{Record: s2})); err != nil || !out.OK {
		t.Fatalf("remove s2 = %+v, %v", out, err)
	}
	waitFor(t, "c2 cancelled", func() bool { _, log := tally(t, a, id); return slices.Contains(log, "undelivered:c2:cancelled") })
	// 待っていない 1 通へのリプライの封筒は、受けるかの設定を通らずにレシーバーを行う道にならない
	if sent := a.receiveReply(Envelope{ID: "x1", From: WorkroomAddress{Host: bID, Workroom: "s2"}, InReplyTo: "w1", Sender: "ai", Args: json.RawMessage(`{"n":1}`)}); sent.Reason != "no-reply-wait" {
		t.Fatalf("forged reply = %+v", sent)
	}
	// ペアリングを解いたら、そのホストとの間の、リプライと承認を待つ覚えを忘れる
	joinedIn(t, bURL, "LB3", "300", "SB3", "s3")
	keep := fmt.Sprintf(`[{"to":{"workroom":"s3","hostId":%q},"id":"q3","text":"残す","replyReceiver":{"receiver":"ex16:tally-receive","on":%q},%s}]`, bID, id, undelivered)
	if out, err := a.Perform(fromWindow(keep, id)); err != nil || !out.OK {
		t.Fatalf("q3 = %+v, %v", out, err)
	}
	waitFor(t, "q3 waits", func() bool { _, ok := pendingOn("残す"); return ok })
	if !b.ApprovePending("q3") {
		t.Fatal("q3 is not pending")
	}
	waitFor(t, "b keeps q3", func() bool { b.mu.Lock(); defer b.mu.Unlock(); _, ok := b.replies.get("q3"); return ok })
	rec = a.pairedHostRecords()[0]
	if out, err := a.Perform(performOne("@matomezu/network:paired-host-remove", json.RawMessage(`{}`), &engine.On{Record: rec.ID})); err != nil || !out.OK {
		t.Fatalf("unpair = %+v, %v", out, err)
	}
	waitFor(t, "both forget", func() bool {
		a.mu.Lock()
		_, replyA := a.replies.get("q3")
		_, approvalA := a.undeliveredWaits.get(undeliveredWaitKey(bID, "q3"))
		a.mu.Unlock()
		b.mu.Lock()
		_, replyB := b.replies.get("q3")
		b.mu.Unlock()
		return !replyA && !approvalA && !replyB
	})
}
