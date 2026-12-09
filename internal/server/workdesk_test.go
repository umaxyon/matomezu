package server

import (
	"encoding/json"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// AI の作業机の読み: ワーカーブックがまだ無ければ空、ページを足すとそのブック（AI の応えを待つアノテーション（伝言・マーク）の数も）。ワークルームのフォルダはその作業机を出す。
// 参加していない AI は断る（エラーにしない）。待つ物の一覧は、話しかけた会話のセッションの AI のワーカーブックのページのアノテーション（伝言・マーク）も出す
func TestTheAIReadsItsWorkdesk(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	as := map[string]string{aiwire.ParticipantHeader: a}
	type entry struct {
		Kind, ID, Title string
		Awaiting        int
	}
	type folder struct {
		ID, Kind, Title string
		Path            []struct{ ID, Title, SystemFolder string }
		Lineup          []entry
		Refused         string
	}
	read := func(id string, header map[string]string) folder {
		t.Helper()
		got, _ := call(t, "GET", s.URL+"/api/ai/folder?folder="+id, "", header)
		got = fullIDs(hub, got)
		var f folder
		if err := json.Unmarshal([]byte(got), &f); err != nil {
			t.Fatalf("folder %s = %s", id, got)
		}
		return f
	}

	// ワークルームを作ったときに、ワークルーム自身のブック（ノートのページ 2 枚）が現れる。ひとりだけのワークルームは管理者になるので、その下に管理者のブックも出る
	empty := read(myWorkdeskFolder, as)
	if empty.ID != myWorkdeskFolder || empty.Kind != kindWorkdesk || empty.Title != "ひよこ" || len(empty.Lineup) != 2 ||
		empty.Lineup[0].Kind != "book" || empty.Lineup[0].Title != "ひよこ" || empty.Lineup[1].Title != "Administrator" ||
		len(empty.Path) != 3 || empty.Path[1].SystemFolder != "@matomezu/base:workrooms" || empty.Path[2].ID != myWorkdeskFolder {
		t.Fatalf("workdesk of a new workroom = %+v", empty)
	}
	if rooms := read(empty.Path[1].ID, as); len(rooms.Lineup) != 1 || rooms.Lineup[0] != (entry{Kind: kindWorkdesk, ID: myWorkdeskFolder, Title: "ひよこ"}) {
		t.Fatalf("workrooms folder = %+v", rooms)
	}
	if other := read(empty.Path[1].ID, nil); len(other.Lineup) != 0 {
		t.Fatalf("workrooms folder for an AI that has not joined = %+v", other)
	}
	// 常駐の myWorkdeskFolder と base の MY_WORKDESK（エンジンが作る文が指す名前）が同じ
	hub.mu.Lock()
	room := hub.actorOfParticipantHeld(a).Workroom
	engineDesk, _ := hub.myWorkdeskHeld(room)
	hub.mu.Unlock()
	if !strings.Contains(engineDesk.ForAI, `"`+myWorkdeskFolder+`"`) {
		t.Fatalf("the workdesk's sentence %q does not name %s", engineDesk.ForAI, myWorkdeskFolder)
	}
	if refused := read(myWorkdeskFolder, nil); !strings.HasPrefix(refused.Refused, "not-joined:") {
		t.Fatalf("workdesk for an AI that has not joined = %+v", refused)
	}

	got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:worker-page-add","args":{"type":"@matomezu/tree:tree","title":"memo","fields":{"root":{"caption":"r"}}}}`, as)
	got = fullIDs(hub, got)
	var added struct {
		OK     bool
		Result struct {
			Book, Page string
			Fields     struct{ Root struct{ ID string } }
		}
	}
	if json.Unmarshal([]byte(got), &added) != nil || !added.OK || added.Result.Book == "" || added.Result.Fields.Root.ID == "" {
		t.Fatalf("worker-page-add = %s", got)
	}
	postPerform(t, s.URL, `{"action":"@matomezu/base:note-add","args":{"workroom":"`+room+`","anchors":["`+added.Result.Fields.Root.ID+`"],"text":"x","removeOnRead":false},"on":{"page":"`+added.Result.Page+`"},"lang":"ja","ids":["c1"],"now":"2026-11-02T00:00:00.000Z"}`)
	desk := read(myWorkdeskFolder, as)
	if len(desk.Lineup) != 2 || desk.Lineup[0].Kind != "book" || desk.Lineup[0].ID != added.Result.Book || desk.Lineup[0].ID != empty.Lineup[0].ID || desk.Lineup[0].Title != "ひよこ" || desk.Lineup[0].Awaiting != 1 {
		t.Fatalf("workdesk with a worker book = %+v", desk)
	}

	var awaiting struct {
		Awaiting []struct{ Entry stageEntry }
	}
	for session, want := range map[string]int{"SA": 1, "": 0} {
		got, _ := call(t, "GET", s.URL+"/api/ai/awaiting?session="+session, "", nil)
		got = fullIDs(hub, got)
		if json.Unmarshal([]byte(got), &awaiting) != nil || len(awaiting.Awaiting) != want || (want == 1 && awaiting.Awaiting[0].Entry.ID != added.Result.Book) {
			t.Fatalf("awaiting for the session %q = %s", session, got)
		}
	}

	records, err := hub.records()
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range records {
		if r.ID != a {
			continue
		}
		hub.mu.Lock()
		text := fullMarked(hub.joinedTextHeld(r, nil, 0)) // 文に埋めた id の印は AI に出るときに外す
		hub.mu.Unlock()
		// 作業が無い間のワーカーブックはワークルーム自身のブックで、その中身（ノートのページ 2 枚と、足したページの名前と id）が続く
		for _, want := range []string{
			"Your worker book (the book of your current work) is your workroom's own book " + added.Result.Book + ".",
			"Your workroom's own book is " + added.Result.Book + " (always on your workdesk",
			"(kind workroom, page ", "(kind operations, page ",
			`Its other pages: "memo" (` + added.Result.Page + `).`,
		} {
			if !strings.Contains(text, want) {
				t.Fatalf("joined text = %q, want %q", text, want)
			}
		}
	}

	// 参加の文の全体は、AI のプログラムが名乗った上限に収める: 字数が足りなければ、ノートは中身を落として id と字数と read_page だけにする
	long := strings.Repeat("あ", 2000)
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/workroom-note:note-line-add","args":{"kind":"workroom","text":"`+long+`"}}`, as); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("note-line-add = %s", got)
	}
	for _, r := range records {
		if r.ID != a {
			continue
		}
		hub.mu.Lock()
		full := hub.joinedTextHeld(r, nil, 0)
		short := hub.joinedTextHeld(r, nil, 2500)
		hub.mu.Unlock()
		if !strings.Contains(full, long) {
			t.Fatalf("joined text without a limit = %q", full)
		}
		if strings.Contains(short, long) || !strings.Contains(short, "has 2000 characters: read it with read_page.") || utf8.RuneCountInString(carriedText+"\n"+short) > 2500 {
			t.Fatalf("joined text within 2500 characters = %q", short)
		}
	}
}

// チケットをカレントにすると、作業机はそのチケットのワーカーブックを上に、ワークルーム自身のブックを下に映す（チケットのブックがまだ無ければ、ワークルーム自身のブックだけ）
func TestTheWorkdeskFollowsTheCurrentTicket(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	as := map[string]string{aiwire.ParticipantHeader: a}
	add := func() string {
		t.Helper()
		got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:worker-page-add","args":{"type":"@matomezu/markdown:markdown","title":"memo"}}`, as)
		got = fullIDs(hub, got)
		var added struct {
			OK     bool
			Result struct{ Book string }
		}
		if json.Unmarshal([]byte(got), &added) != nil || !added.OK || added.Result.Book == "" {
			t.Fatalf("worker-page-add = %s", got)
		}
		return added.Result.Book
	}
	lineup := func() []string {
		t.Helper()
		got, _ := call(t, "GET", s.URL+"/api/ai/folder?folder="+myWorkdeskFolder, "", as)
		got = fullIDs(hub, got)
		var f struct{ Lineup []struct{ ID, Title string } }
		if json.Unmarshal([]byte(got), &f) != nil {
			t.Fatalf("workdesk = %s", got)
		}
		// ひとりだけのワークルームは管理者なので、最後に出る管理者のブックは除いて見る
		ids := []string{}
		for _, e := range f.Lineup {
			if e.Title == "Administrator" {
				continue
			}
			ids = append(ids, e.ID)
		}
		return ids
	}
	own := add()
	if got, _ := call(t, "GET", s.URL+"/api/ai/folder?folder="+myWorkdeskFolder, "", as); strings.Contains(got, `"work"`) {
		t.Fatalf("workdesk with no current work = %s", got)
	}
	var project string
	for id := range recordsOf(t, s.URL, "@matomezu/taskboard:project") {
		project = id
	}
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"y","lane":"Doing","assignees":["ひよこ"]}}`, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("ticket-add = %s", got)
	}
	if ids := lineup(); len(ids) != 1 || ids[0] != own {
		t.Fatalf("workdesk before the ticket's first page = %v, want the own book %s", ids, own)
	}
	// ワーカーブックがまだ無くても、作業机と参加の文は取り組んでいるチケットを名指す
	var work struct {
		Work struct{ Kind, ID, Title string }
	}
	got, _ := call(t, "GET", s.URL+"/api/ai/folder?folder="+myWorkdeskFolder, "", as)
	got = fullIDs(hub, got)
	if json.Unmarshal([]byte(got), &work) != nil || work.Work.Kind != "@matomezu/taskboard:ticket" || work.Work.ID == "" || !strings.HasSuffix(work.Work.Title, " y") {
		t.Fatalf("workdesk's work = %s", got)
	}
	records, err := hub.records()
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, r := range records {
		if r.ID != a {
			continue
		}
		found = true
		hub.mu.Lock()
		text := fullMarked(hub.joinedTextHeld(r, nil, 0)) // 文に埋めた id の印は AI に出るときに外す
		hub.mu.Unlock()
		if want := "Your current work is " + work.Work.Title + `. Read it: read_records with kind "@matomezu/taskboard:ticket" and id "` + work.Work.ID + `".`; !strings.Contains(text, want) {
			t.Fatalf("joined text = %q, want %q", text, want)
		}
		// 参加の文には、ワークルーム自身のブックのノートの中身と、ほかのページの名前と id も続く（作業中でも）
		for _, want := range []string{"Your workroom's own book is " + own + " (always on your workdesk", "(kind workroom, page ", "(kind operations, page ", "Its other pages: ", "do not repeat it to the user"} {
			if !strings.Contains(text, want) {
				t.Fatalf("joined text = %q, want %q", text, want)
			}
		}
	}
	if !found {
		t.Fatalf("participant %s is not in the records", a)
	}
	ticket := add()
	if ids := lineup(); ticket == own || len(ids) != 2 || ids[0] != ticket || ids[1] != own {
		t.Fatalf("workdesk = %v, want the ticket's book %s and then the own book %s", ids, ticket, own)
	}
	// 答え待ちの数え方が引くブックは、チケットのブックとワークルーム自身のブックと、管理者なら管理者のブック
	if books := hub.MyWorkdeskBooks(a); len(books) != 3 || books[0].ID != ticket || books[1].ID != own || books[2].Title != "Administrator" {
		t.Fatalf("MyWorkdeskBooks = %v, want %s and %s", books, ticket, own)
	}
	// 作業中も、owner workroom で書いたワークルーム自身のブックの伝言は、その AI の答え待ちに数える
	got, _ = call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:worker-page-add","args":{"type":"@matomezu/tree:tree","title":"manage","fields":{"root":{"caption":"r"}},"owner":"workroom"}}`, as)
	got = fullIDs(hub, got)
	var added struct {
		OK     bool
		Result struct {
			Book, Page string
			Fields     struct{ Root struct{ ID string } }
		}
	}
	if json.Unmarshal([]byte(got), &added) != nil || !added.OK || added.Result.Book != own {
		t.Fatalf("worker-page-add with owner workroom = %s", got)
	}
	hub.mu.Lock()
	room := hub.actorOfParticipantHeld(a).Workroom
	hub.mu.Unlock()
	postPerform(t, s.URL, `{"action":"@matomezu/base:note-add","args":{"workroom":"`+room+`","anchors":["`+added.Result.Fields.Root.ID+`"],"text":"x","removeOnRead":false},"on":{"page":"`+added.Result.Page+`"},"lang":"ja","ids":["c1"],"now":"2026-11-02T00:00:00.000Z"}`)
	got, _ = call(t, "GET", s.URL+"/api/ai/awaiting?session=SA", "", nil)
	got = fullIDs(hub, got)
	var awaiting struct {
		Awaiting []struct{ Entry stageEntry }
	}
	if json.Unmarshal([]byte(got), &awaiting) != nil || len(awaiting.Awaiting) != 1 || awaiting.Awaiting[0].Entry.ID != own {
		t.Fatalf("awaiting on the own book while working = %s", got)
	}
}

// チケットの全文（read_records の id・ids）は、そのチケットのワーカーブック（AI に見せるバックヤードの物）の id とページの数を books に添える。
// ほかのワークルームの AI も読め、ブックの無いチケットには添えない
func TestTicketRecordsAnswerTheirWorkerBooks(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	as := map[string]string{aiwire.ParticipantHeader: a}
	const ticket = "@matomezu/taskboard:ticket"
	var project string
	for id := range recordsOf(t, s.URL, "@matomezu/taskboard:project") {
		project = id
	}
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"y","lane":"Doing","assignees":["ひよこ"]}}`, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("ticket-add = %s", got)
	}
	var book string
	for _, title := range []string{"memo", "plan"} {
		got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:worker-page-add","args":{"type":"@matomezu/markdown:markdown","title":"`+title+`"}}`, as)
		got = fullIDs(hub, got)
		var added struct {
			OK     bool
			Result struct{ Book string }
		}
		if json.Unmarshal([]byte(got), &added) != nil || !added.OK {
			t.Fatalf("worker-page-add = %s", got)
		}
		book = added.Result.Book
	}
	if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"z","lane":"unsorted"},"lang":"ja","ids":["bare"],"now":"2026-11-12T00:00:00.000Z"}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-add = %s", got)
	}
	var worked string
	for id := range recordsOf(t, s.URL, ticket) {
		if id != "bare" {
			worked = id
		}
	}
	b := joinedIn(t, s.URL, "LB", "100", "SB", "からす")
	noticeOf(t, s.URL, b)
	bs := map[string]string{aiwire.ParticipantHeader: b}
	want := `[{"backyard":"@matomezu/base:tickets-history","book":"` + book + `","pages":2}]`
	if got, _ := call(t, "GET", s.URL+"/api/ai/records?kind="+ticket+"&id="+worked, "", bs); !strings.Contains(fullIDs(hub, got), `"books":`+want) {
		t.Fatalf("the worked ticket in full = %s", got)
	}
	if got, _ := call(t, "GET", s.URL+"/api/ai/records?kind="+ticket+"&id=bare", "", bs); strings.Contains(fullIDs(hub, got), `"books"`) {
		t.Fatalf("a ticket without a worker book = %s", got)
	}
	if got, _ := call(t, "GET", s.URL+"/api/ai/records?kind="+ticket+"&ids="+worked+"&ids=bare", "", bs); !strings.Contains(fullIDs(hub, got), `"books":{"`+worked+`":`+want+`}`) {
		t.Fatalf("the tickets in full = %s", got)
	}
}
