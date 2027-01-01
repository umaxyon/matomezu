package server

import (
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
)

// 同じホストの管理者の頼みに印が付くのは、利用者が王冠で選んだ管理者だけ（受け入れで自動に付いた管理者には付かない）。
// 選び直すと、印は新しい管理者に移る
func TestAdminMarkFollowsTheUserChoice(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ") // 最初の受け入れで自動的に管理者
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, a)
	noticeOf(t, s.URL, b)

	roomB := ""
	for id, r := range recordsOf(t, s.URL, "@matomezu/base:workroom") {
		if r["name"] == "すずめ" {
			roomB = id
		}
	}
	if roomB == "" {
		t.Fatal("the workroom すずめ is not there")
	}

	// 自動で決まった管理者の頼みには、印が付かない
	if sent, _ := sendMessage(t, s.URL, a, "すずめ", "自動"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	if got := wakes(hub, hub.OpenWakesWith("200", "", "", WakeLimits{})); strings.Join(got, "|") != `matomezu from AI "ひよこ": "自動"`+messageWorkflow {
		t.Fatalf("before the choice, wakes = %q", got)
	}

	// 利用者が管理者ノートに 1 行書いておく
	note := ""
	hub.mu.Lock()
	for id, p := range hub.pages {
		if strings.Contains(string(p.body), `"which":"admin"`) {
			note = id
		}
	}
	hub.mu.Unlock()
	if _, got := postPerform(t, s.URL, `{"action":"@matomezu/workroom-note:note-line-add","args":{"kind":"admin","page":"`+note+`","text":"起票はレーンを決めて"},"lang":"ja","now":"2026-11-08T01:00:30.000Z"}`); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("note-line-add = %s", got)
	}
	// 利用者が「すずめ」を管理者に選ぶと、そこからの頼みに印が付く
	if _, got := postPerform(t, s.URL, `{"action":"@matomezu/base:admin-set","args":{"workroom":"`+roomB+`"},"on":{"record":"admin"},"lang":"ja","now":"2026-11-08T01:01:00.000Z"}`); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("admin-set = %s", got)
	}
	sent, told := sendMessage(t, s.URL, b, "ひよこ", "頼み")
	if !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	// 新しい管理者には、管理者になった事の知らせに、その時点の管理者ノートの中身が続く（呼び出しの結果に添って届く）
	if !strings.Contains(told, "made your workroom the administrator") || !strings.Contains(told, "起票はレーンを決めて") {
		t.Fatalf("the new administrator is told %q", told)
	}
	// 前の管理者には、外れた事の知らせ（ノートの中身は続かない）が先に届いている
	if got := wakes(hub, hub.OpenWakesWith("100", "", "", WakeLimits{})); len(got) != 2 || !strings.Contains(got[0], "no longer the administrator") || strings.Contains(got[0], "起票はレーンを決めて") || got[1] != `matomezu from AI "すずめ" (as your user's request): "頼み"`+messageWorkflow {
		t.Fatalf("after the choice, wakes = %q", got)
	}
}

// 管理者向けの案内（各ワークルームの一覧と、管理者の場面の指示）は、受け入れで自動に付いた管理者にも、利用者が選んだ管理者にも渡り、管理者でないワークルームには渡らない
func TestAdminGuideGoesToTheAutomaticAndTheChosenAdmin(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	const list, instruction = "The workrooms, for you as the administrator", "As administrator: "
	check := func(who, text string, want bool) {
		t.Helper()
		for _, part := range []string{list, instruction} {
			if strings.Contains(text, part) != want {
				t.Errorf("%s: has %q = %v, want %v in %q", who, part, !want, want, text)
			}
		}
	}
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ") // 最初の受け入れで自動的に管理者
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	check("automatic", noticeOf(t, s.URL, a), true)
	check("not the administrator", noticeOf(t, s.URL, b), false)

	rooms := map[string]string{}
	for id, r := range recordsOf(t, s.URL, "@matomezu/base:workroom") {
		rooms[r["name"].(string)] = id
	}
	if _, got := postPerform(t, s.URL, `{"action":"@matomezu/base:admin-set","args":{"workroom":"`+rooms["すずめ"]+`"},"on":{"record":"admin"},"lang":"ja","now":"2026-11-08T01:01:00.000Z"}`); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("admin-set = %s", got)
	}
	// 参加を伝える文に続く物を、付け替えたあとのワークルームで組み直す
	guide := func(room string) string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		text, _ := hub.joinedBriefingHeld(rooms[room], 20000, engine.BriefingAll)
		parts, _ := hub.instructionsHeld("all", participantRecord{Workroom: rooms[room], AI: "codex", Model: "gpt"})
		for _, p := range parts {
			text += "\n" + p.Text
		}
		return text
	}
	check("chosen", guide("すずめ"), true)
	check("no longer the administrator", guide("ひよこ"), false)
}
