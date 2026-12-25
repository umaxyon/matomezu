package server

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

type trialRequestSeen struct {
	State struct{ Kind, Why string }
}

type arrivedTrialSeen struct {
	State struct{ Kind string }
}

// AI が頼んだワークフローの試験を、利用者がペアリングしたホストへ送ると、許しているホストに届き、結果が頼みに返る。もう一度返した結果は頼んだホストが断り、
// 届いた試験は、それで消える
func TestTrialRequestGoesToThePairedHostAndComesBack(t *testing.T) {
	t.Parallel()
	const (
		request = "@matomezu/model-trial:trial-request"
		arrived = "@matomezu/model-trial:arrived-trial"
	)
	as, bs, a, b := pairedWorlds(t)
	at := time.Now().UTC()
	byUser := func(url, action, args, record string) {
		t.Helper()
		on := ""
		if record != "" {
			on = `"on":{"record":"` + record + `"},`
		}
		if _, out := postPerform(t, url, `{"action":"`+action+`","args":`+args+`,`+on+`"lang":"ja","now":"`+at.Format("2006-01-02T15:04:05.000Z")+`","client":"window-1"}`); !strings.Contains(out, `"ok":true`) {
			t.Fatalf("%s: %s", action, out)
		}
	}
	// 頼むホストは、プラグインメッセージを許可しないままで、結果を受ける
	byUser(bs.URL, "@matomezu/network:paired-host-receiver-payloads-set", `{"receiverPayloads":"accepted"}`, b.pairedHostRecords()[0].ID)
	byUser(bs.URL, "@matomezu/model-trial:trial-allow-set", `{"pairedHost":"`+b.pairedHostRecords()[0].ID+`","allowed":true}`, "")
	_, made := postPerform(t, as.URL, `{"action":"@matomezu/taskboard:project-add","args":{"name":"試す"},"lang":"ja","now":"2026-12-25T00:00:00.000Z","client":"window-1"}`)
	var project struct{ Result struct{ Project string } }
	if json.Unmarshal([]byte(made), &project) != nil || project.Result.Project == "" {
		t.Fatalf("project-add: %s", made)
	}
	args, _ := json.Marshal(map[string]any{
		"action": "@matomezu/model-trial:trial-request-ask",
		"args":   map[string]string{"workroom": "codex", "host": a.HostPeers().Paired[0].Label, "reason": "確かめたい", "project": project.Result.Project},
	})
	if _, out := send(t, "POST", as.URL+"/api/ai/perform", string(args), joinedAI(t, as)); !strings.Contains(out, `"ok":true`) {
		t.Fatalf("ask: %s", out)
	}
	var id string
	for id = range heldRecords[trialRequestSeen](t, a, request) {
	}
	byUser(as.URL, "@matomezu/model-trial:trial-request-send", `{"workflow":{"project":"`+project.Result.Project+`","conditions":[]}}`, id)
	waitFor(t, "the trial arrives", func() bool { return len(heldRecords[arrivedTrialSeen](t, b, arrived)) == 1 })
	var came string
	for came = range heldRecords[arrivedTrialSeen](t, b, arrived) {
	}
	byUser(bs.URL, "@matomezu/model-trial:arrived-trial-return", `{"why":"no-ai"}`, came)
	waitFor(t, "the result comes back", func() bool {
		s := heldRecords[trialRequestSeen](t, a, request)[id].State
		return s.Kind == "not-started" && s.Why == "no-ai"
	})
	at = at.Add(11 * time.Minute)
	byUser(bs.URL, "@matomezu/model-trial:arrived-trial-return", `{}`, came)
	waitFor(t, "the arrived trial is gone", func() bool { return len(heldRecords[arrivedTrialSeen](t, b, arrived)) == 0 })
}
