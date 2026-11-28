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

// pairedReceiverWorlds は、ペアリングした 2 つのホスト（a・b）の両方に ex16 を足して有効にし、b のワークルーム「s2」に AI（ホスト 200）を入れた世界。
// a の窓が送る 1 通を数えるかぞえの id と、b の参加者の id
func pairedReceiverWorlds(t *testing.T) (a, b *Hub, bURL, tallyID, s2 string) {
	t.Helper()
	_, bs, a, b := pairedWorlds(t)
	for _, h := range []*Hub{a, b} {
		if _, err := h.LinkPlugin("../../test/added-plugins/ex16"); err != nil {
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
	return a, b, bs.URL, tallies(a)[0], s2
}

// ほかのホストへの matomezu ペイロード: 送ったバルクは運び終わるのを待たずに答え、運べなかった 1 通は送ったホストで届かなかった結果の先を行う（理由は決めた物だけ）
func TestPayloadsAcrossHosts(t *testing.T) {
	t.Parallel()
	a, b, bURL, id, s2 := pairedReceiverWorlds(t)
	bID := b.selfHostID()
	undelivered := fmt.Sprintf(`"undelivered":{"receiver":"ex16:tally-undelivered","on":%q}`, id)
	cases := []struct {
		name     string
		payloads string
		ok       bool
		wakes    []string // b の参加者 s2 に届く行
		log      string   // a のかぞえに残る、届かなかった結果
	}{
		{name: "the user's payload to a workroom on the other host",
			payloads: fmt.Sprintf(`[{"to":{"workroom":"s2","hostId":%q},"text":"やあ"}]`, bID), ok: true,
			wakes: []string{`matomezu from the user on host "a": "やあ"`}},
		{name: "nobody is in the workroom on the other host",
			payloads: fmt.Sprintf(`[{"to":{"workroom":"だれもいない","hostId":%q},"id":"w1","text":"t",%s}]`, bID, undelivered), ok: true,
			log: "undelivered:w1:no-recipient"},
		{name: "no paired host has the id, with undelivered",
			payloads: fmt.Sprintf(`[{"to":{"workroom":"s2","hostId":"nohost"},"id":"w2","text":"t",%s}]`, undelivered), ok: true,
			log: "undelivered:w2:refused"},
		{name: "no paired host has the id, without undelivered",
			payloads: `[{"to":{"workroom":"s2","hostId":"nohost"},"text":"t"}]`},
	}
	for _, c := range cases {
		out, err := a.Perform(fromWindow(c.payloads, id))
		if err != nil || out.OK != c.ok {
			t.Fatalf("%s: performed = %+v, %v", c.name, out, err)
		}
		if c.wakes != nil {
			var got []string
			waitFor(t, c.name, func() bool {
				got = append(got, wakes(b, b.OpenWakesWith("200", "", WakeLimits{}))...)
				return len(got) >= len(c.wakes)
			})
			if !slices.Equal(got, c.wakes) {
				t.Fatalf("%s: wakes = %q", c.name, got)
			}
		}
		if c.log != "" {
			waitFor(t, c.name, func() bool { _, log := tally(t, a, id); return slices.Contains(log, c.log) })
		}
	}
	// レシーバー宛て: 受ける側の利用者が受けるにするまでは not-accepted。受けるにすると、そのペアリングしたホストを行う者にしてレシーバーを行い、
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
		{id: "r4", n: 1, next: `[{"to":{"workroom":"s2"},"text":"届いた"}]`, bLog: "user::r4:@" + aID, wake: `matomezu from the user on host "a": "届いた"`},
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
			var got []string
			waitFor(t, c.id, func() bool {
				got = append(got, wakes(b, b.OpenWakesWith("200", "", WakeLimits{}))...)
				return len(got) > 0
			})
			if !slices.Equal(got, []string{c.wake}) {
				t.Fatalf("%s: wakes = %q", c.id, got)
			}
		}
	}
	if n, _ := tally(t, b, bTally); n != 3 { // r3 と、ほかのホストへ送ろうとした r5 は断られて数えない
		t.Fatalf("b counted %d", n)
	}
	// 返事: 返事を受けるレシーバーを書いた 1 通は、受けた AI が 1 回だけ返せ、送ったホストで、返したホストを行う者にしてそのレシーバーを行う（受けるかの設定に関わらない）
	ask := fmt.Sprintf(`[{"to":{"workroom":"s2","hostId":%q},"id":"q1","text":"いくつ？","replyReceiver":{"receiver":"ex16:tally-receive","on":%q}}]`, bID, id)
	if out, err := a.Perform(fromWindow(ask, id)); err != nil || !out.OK {
		t.Fatalf("ask = %+v, %v", out, err)
	}
	var got []string
	waitFor(t, "the question", func() bool {
		got = append(got, wakes(b, b.OpenWakesWith("200", "", WakeLimits{}))...)
		return len(got) > 0
	})
	if !slices.Equal(got, []string{`matomezu from the user on host "a": "いくつ？" (replyTo "q1")`}) {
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
	if sent := reply(); sent.OK || sent.Reason != "no-reply-wait" { // 返せたら、その 1 通の承認待ちも消える（下の pending）
		t.Fatalf("second reply = %+v", sent)
	}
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
	// 待っていない 1 通への返事の封筒は、受けるかの設定を通らずにレシーバーを行う道にならない
	if sent := a.receiveReply(Envelope{ID: "x1", From: Address{Host: bID, Workroom: "s2"}, InReplyTo: "w1", Args: json.RawMessage(`{"n":1}`)}); sent.Reason != "no-reply-wait" {
		t.Fatalf("forged reply = %+v", sent)
	}
	// 届かなかった結果の理由は、決めた物だけ
	for wire, r := range undeliveredReasons {
		if !slices.Contains([]string{"not-accepted", "refused", "unreachable", "no-answer", "no-recipient", "rally-limit", "hop-limit", "cancelled"}, r) {
			t.Fatalf("%s gives %s", wire, r)
		}
	}
	// 利用者から届いた 1 通も、送り手のホストの requests が ask-user なら承認待ちになる（送り手のワークルームは無い）。
	b.mu.Lock()
	pending := b.pendingListHeld()
	b.mu.Unlock()
	// b のレシーバーの run が返した物（r4）も、a の利用者から届いた物と同じ
	if len(pending) != 2 || pending[0].Receiver != s2 || pending[0].SenderRoom != "" || pending[0].Body != "やあ" || pending[1].Body != "届いた" || pending[1].SenderHostName != "a" {
		t.Fatalf("pending = %+v", pending)
	}
}
