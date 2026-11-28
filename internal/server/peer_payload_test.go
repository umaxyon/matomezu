package server

import (
	"encoding/json"
	"fmt"
	"slices"
	"testing"
)

// pairedReceiverWorlds は、ペアリングした 2 つのホスト（a・b）の両方に ex16 を足して有効にし、b のワークルーム「s2」に AI（ホスト 200）を入れた世界。
// a の窓が送る 1 通を数えるかぞえの id と、b の参加者の id
func pairedReceiverWorlds(t *testing.T) (a, b *Hub, tallyID, s2 string) {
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
	return a, b, tallies(a)[0], s2
}

// ほかのホストへの matomezu ペイロード: 送ったバルクは運び終わるのを待たずに答え、運べなかった 1 通は送ったホストで届かなかった結果の先を行う（理由は決めた物だけ）
func TestPayloadsAcrossHosts(t *testing.T) {
	t.Parallel()
	a, b, id, s2 := pairedReceiverWorlds(t)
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
	// 届かなかった結果の理由は、決めた物だけ
	for wire, r := range undeliveredReasons {
		if !slices.Contains([]string{"not-accepted", "refused", "unreachable", "no-answer", "no-recipient", "rally-limit", "hop-limit"}, r) {
			t.Fatalf("%s gives %s", wire, r)
		}
	}
	// 利用者から届いた 1 通も、送り手のホストの requests が ask-user なら承認待ちになる（送り手のワークルームは無い）
	b.mu.Lock()
	pending := b.pendingListHeld()
	b.mu.Unlock()
	if len(pending) != 1 || pending[0].Receiver != s2 || pending[0].SenderRoom != "" || pending[0].Body != "やあ" {
		t.Fatalf("pending = %+v", pending)
	}
}
