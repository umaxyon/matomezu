package server

import (
	"path/filepath"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// workLinePlugin は、今の作業（チケット）のプロジェクトの、見えている用語集のページの名前を作業の行で答える追加プラグイン
const workLinePlugin = `import { z } from "matomezu"
const TICKET = "@matomezu/taskboard:ticket"
const PROJECT = "@matomezu/taskboard:project"
export default {
  id: "lines",
  subjects: [{
    id: "lines:thing",
    title: "@matomezu/base:Language",
    aiDescription: "t",
    record: z.strictObject({ id: z.string() }),
    aiWorkLineReads: [TICKET],
    aiWorkLine: (work, read, library) => {
      const ticket = read.record(work.subject, work.id)
      const pages = library.pagesIn("@matomezu/taskboard:project-info", { subject: PROJECT, id: ticket.project })
      const page = pages.find(p => p.type === "@matomezu/project-glossary:project-glossary")
      return page ? "WORK-LINE glossary." : undefined
    },
  }],
}`

// 作業の行（対象の定義の aiWorkLine）は、今の作業が替わった知らせ（ほかの AI が受ける物と、行った AI が結果の知らせで受ける物）と参加を伝える文に続く。
// 隠しページは作業の行を答えるプラグインに渡らない
func TestWorkLinesFollowTheWorkChangeAndTheJoinedText(t *testing.T) {
	t.Parallel()
	for _, state := range []string{"on", "off"} {
		s, hub := joinWorld(t, joinStore(t))
		hub.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
		if got := installAt(t, s, pluginDir(t, "lines", map[string]string{"index.ts": workLinePlugin, "ui.tsx": "export default 1"})); !strings.Contains(got, `"ok":true`) {
			t.Fatalf("link = %s", got)
		}
		turnOn(t, hub, "lines")
		a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
		b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
		if got := noticeOf(t, s.URL, a); strings.Contains(got, "WORK-LINE") {
			t.Fatalf("%s: the joined text without work = %s", state, got)
		}
		var project string
		for id := range recordsOf(t, s.URL, "@matomezu/taskboard:project") {
			project = id
		}
		if _, got := postPerform(t, s.URL, `{"action":"@matomezu/project-glossary:glossary-switch","args":{"project":"`+project+`","state":"on"}}`); !strings.Contains(got, `"ok":true`) {
			t.Fatalf("glossary-switch on = %s", got)
		}
		if state == "off" {
			if _, got := postPerform(t, s.URL, `{"action":"@matomezu/project-glossary:glossary-switch","args":{"project":"`+project+`","state":"off"}}`); !strings.Contains(got, `"ok":true`) {
				t.Fatalf("glossary-switch off = %s", got)
			}
		}
		add := func(room string) string {
			return `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"` + project + `","name":"x","lane":"Doing","assignees":["` + room + `"]}}`
		}
		if _, got := postPerform(t, s.URL, add("すずめ")); !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add = %s", got)
		}
		woke := strings.Join(wakes(hub, hub.OpenWakesWith("200", "", "", WakeLimits{})), "\n")
		own, _ := call(t, "POST", s.URL+"/api/ai/perform", add("ひよこ"), map[string]string{aiwire.ParticipantHeader: a})
		records, err := hub.records()
		if err != nil {
			t.Fatal(err)
		}
		joined := ""
		for _, r := range records {
			if r.ID == b {
				hub.mu.Lock()
				joined = hub.joinedTextHeld(r, nil, 0)
				hub.mu.Unlock()
			}
		}
		for name, got := range map[string]string{"wake": woke, "own notice": own, "joined": joined} {
			if !strings.Contains(got, "Your current work is") {
				t.Fatalf("%s: %s does not tell the work: %s", state, name, got)
			}
			if strings.Count(got, "WORK-LINE glossary.") != map[string]int{"on": 1, "off": 0}[state] {
				t.Errorf("%s: %s = %s", state, name, got)
			}
		}
	}
}
