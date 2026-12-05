package server

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

// AI は、見せる種類（aiBrief のある対象）のレコードを、一覧（where で絞る）か 1 件で読める。無い種類・無いレコードは 404、在るが見せない種類は 400 で見せない種類だと断る
func TestAIReadsRecords(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	ai := map[string]string{"Authorization": "Bearer secret"}
	const project, ticket = "@matomezu/taskboard:project", "@matomezu/taskboard:ticket"
	_, got := send(t, "GET", s.URL+"/api/ai/records?kind="+project, "", ai)
	got = fullIDs(hubOf(s), got)
	var list struct {
		Records []struct{ ID, Brief string }
		Total   int
	}
	if err := json.Unmarshal([]byte(got), &list); err != nil || list.Total != 1 {
		t.Fatalf("projects = %s", got)
	}
	p := list.Records[0].ID
	for i, name := range []string{"first", "second"} {
		body := fmt.Sprintf(`{"action":"@matomezu/taskboard:ticket-add","args":{"project":%q,"name":%q,"lane":"unsorted"},"lang":"ja","ids":["t%d"],"now":"2026-11-12T00:00:00.000Z"}`, p, name, i+1)
		if _, got := postPerform(t, s.URL, body); !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add = %s", got)
		}
	}
	// 並びは種類が決める（チケットは番号の順）。題の番号はプロジェクトのプレフィクス付き
	_, got = send(t, "GET", s.URL+"/api/ai/records?kind="+ticket+"&where.project="+p, "", ai)
	if !strings.Contains(got, `"records":[{"id":"t1","brief":"T-0001 first`) || !strings.Contains(got, `"total":2`) {
		t.Fatalf("tickets = %s", got)
	}
	if _, got = send(t, "GET", s.URL+"/api/ai/records?kind="+ticket+"&where.number=2", "", ai); !strings.Contains(got, `"total":1`) {
		t.Fatalf("where number = %s", got)
	}
	// チケット履歴は、どのチケットの行か（ticket）と題（topic）で絞れる。ほかの項目では断る
	const history = "@matomezu/taskboard:ticket-history"
	hbody := `{"action":"@matomezu/taskboard:ticket-history-add","args":{"ticket":"t1","topic":"@matomezu/taskboard:topic-status","text":"working"},"lang":"ja","ids":["h1"],"now":"2026-11-12T00:00:00.000Z"}`
	if _, got = postPerform(t, s.URL, hbody); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-history-add = %s", got)
	}
	if _, got = send(t, "GET", s.URL+"/api/ai/records?kind="+history+"&where.ticket=t1", "", ai); !strings.Contains(got, `"total":1`) {
		t.Fatalf("history of t1 = %s", got)
	}
	if _, got = send(t, "GET", s.URL+"/api/ai/records?kind="+history+"&where.ticket=t2", "", ai); !strings.Contains(got, `"total":0`) {
		t.Fatalf("history of t2 = %s", got)
	}
	if code, got := send(t, "GET", s.URL+"/api/ai/records?kind="+history+"&where.text=working", "", ai); code != 400 || !strings.Contains(got, "its index keys: ticket, topic, at") {
		t.Fatalf("history where text = %d %s", code, got)
	}
	// where は索引キーだけ: 索引キーでない名前は断り（理由に索引キーを並べ）、数のキーは数で受ける
	if code, got := send(t, "GET", s.URL+"/api/ai/records?kind="+ticket+"&where.name=first", "", ai); code != 400 || !strings.Contains(got, "name is not an index key of this kind (its index keys: project, lane, assigned, lead, number, story, releaseNote, completedAt)") {
		t.Fatalf("where name = %d %s", code, got)
	}
	if code, got := send(t, "GET", s.URL+"/api/ai/records?kind="+ticket+"&where.number=two", "", ai); code != 400 || !strings.Contains(got, "number is a number") {
		t.Fatalf("where number two = %d %s", code, got)
	}
	if _, got = send(t, "GET", s.URL+"/api/ai/records?kind="+ticket+"&where.project=nothing", "", ai); !strings.Contains(got, `"total":0`) {
		t.Fatalf("where nothing = %s", got)
	}
	if _, got = send(t, "GET", s.URL+"/api/ai/records?kind="+ticket+"&id=t1", "", ai); !strings.Contains(got, `"record":{`) || !strings.Contains(got, `"name":"first"`) {
		t.Fatalf("one ticket = %s", got)
	}
	for _, q := range []string{"kind=nothing", "kind=" + ticket + "&id=nothing"} {
		if code, got := send(t, "GET", s.URL+"/api/ai/records?"+q, "", ai); code != 404 || !strings.Contains(got, "there is no such kind or record") {
			t.Fatalf("%s = %d %s", q, code, got)
		}
	}
	// 在るが AI に見せない種類（aiBrief の無い種類）は、無い種類とは分けて、見せない種類だと断る（一覧でも 1 件でも）
	for _, q := range []string{"kind=@matomezu/base:participant", "kind=@matomezu/base:participant&id=p1"} {
		if code, got := send(t, "GET", s.URL+"/api/ai/records?"+q, "", ai); code != 400 || !strings.Contains(got, "the kind @matomezu/base:participant is not shown to AI (its plugin gives it no aiBrief)") {
			t.Fatalf("%s = %d %s", q, code, got)
		}
	}
	if code, _ := send(t, "GET", s.URL+"/api/ai/records", "", ai); code != 400 {
		t.Fatalf("no kind = %d", code)
	}
}

// 完了のチケット（閉じた時点を持つチケット）は、既定の一覧に載せず、載せなかった数を添える。unlisted の include は全部（番号の順）、
// only は載せない物だけを閉じた新しい順に（行に閉じた時点を添え、件数と続きは種類の決めた物）。載せない物の仕組みを持たない種類には include・only を渡せない
func TestAIListLeavesOutCompletedTickets(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	ai := map[string]string{"Authorization": "Bearer secret"}
	const project, ticket = "@matomezu/taskboard:project", "@matomezu/taskboard:ticket"
	_, got := send(t, "GET", s.URL+"/api/ai/records?kind="+project, "", ai)
	got = fullIDs(hubOf(s), got)
	var list struct{ Records []struct{ ID string } }
	if err := json.Unmarshal([]byte(got), &list); err != nil || len(list.Records) != 1 {
		t.Fatalf("projects = %s", got)
	}
	p := list.Records[0].ID
	for i, name := range []string{"first", "second", "third", "fourth"} {
		body := fmt.Sprintf(`{"action":"@matomezu/taskboard:ticket-add","args":{"project":%q,"name":%q,"lane":"unsorted"},"lang":"ja","ids":["t%d"],"now":"2026-11-12T00:00:00.000Z"}`, p, name, i+1)
		if _, got := postPerform(t, s.URL, body); !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add = %s", got)
		}
	}
	// 閉じる順は t2・t1・t3（閉じた新しい順は t3・t1・t2）
	for i, id := range []string{"t2", "t1", "t3"} {
		done := fmt.Sprintf(`{"action":"@matomezu/taskboard:ticket-complete","args":{},"on":{"record":%q},"lang":"ja","ids":["h%d"],"now":"2026-11-1%dT00:00:00.000Z"}`, id, i+1, i+3)
		if _, got := postPerform(t, s.URL, done); !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-complete = %s", got)
		}
	}
	query := "/api/ai/records?kind=" + ticket + "&where.project=" + p
	_, got = send(t, "GET", s.URL+query, "", ai)
	if !strings.Contains(got, `"total":1`) || !strings.Contains(got, `"unlisted":3`) || !strings.Contains(got, "fourth") || strings.Contains(got, "first") {
		t.Fatalf("default = %s", got)
	}
	_, got = send(t, "GET", s.URL+query+"&unlisted=include", "", ai)
	if !strings.Contains(got, `"total":4`) || strings.Contains(got, `"unlisted"`) || strings.Index(got, "first") > strings.Index(got, "second") {
		t.Fatalf("include = %s", got)
	}
	ids := func(got string) (out []string, completedAt []string) {
		var l struct {
			Records []struct{ ID, CompletedAt string }
			Older   int
		}
		if err := json.Unmarshal([]byte(got), &l); err != nil {
			t.Fatalf("list = %s", got)
		}
		for _, r := range l.Records {
			out = append(out, r.ID)
			completedAt = append(completedAt, r.CompletedAt)
		}
		return out, completedAt
	}
	_, got = send(t, "GET", s.URL+query+"&unlisted=only", "", ai)
	if got, at := ids(got); strings.Join(got, ",") != "t3,t1,t2" || at[0] != "2026-11-15T00:00:00.000Z" {
		t.Fatalf("only = %v %v", got, at)
	}
	_, got = send(t, "GET", s.URL+query+"&unlisted=only&limit=1", "", ai)
	if got2, _ := ids(got); strings.Join(got2, ",") != "t3" || !strings.Contains(got, `"older":2`) {
		t.Fatalf("only limit 1 = %s", got)
	}
	_, got = send(t, "GET", s.URL+query+"&unlisted=only&before=t3", "", ai)
	if got, _ := ids(got); strings.Join(got, ",") != "t1,t2" {
		t.Fatalf("only before t3 = %v", got)
	}
	// 完了のレーンから出すと、閉じた時点が外れて既定の一覧に戻る
	lanes := `{"action":"@matomezu/taskboard:ticket-update","args":{"lane":"unsorted"},"on":{"record":"t1"},"lang":"ja","ids":[],"now":"2026-11-16T00:00:00.000Z"}`
	if _, got := postPerform(t, s.URL, lanes); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-update = %s", got)
	}
	_, got = send(t, "GET", s.URL+query, "", ai)
	if got, _ := ids(got); strings.Join(got, ",") != "t1,t4" {
		t.Fatalf("default after reopen = %v", got)
	}
	for _, q := range []string{
		"kind=@matomezu/taskboard:ticket-history&unlisted=only", // 載せない物の無い種類
		"kind=" + ticket + "&id=t1&unlisted=include",            // id と一緒には渡せない
		"kind=" + ticket + "&unlisted=nothing",
	} {
		if code, _ := send(t, "GET", s.URL+"/api/ai/records?"+q, "", ai); code != 400 {
			t.Fatalf("%s = %d", q, code)
		}
	}
}
