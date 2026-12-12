package server

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// エクスポートの口は、プロジェクトと、それを消すと一緒に消える物（チケット・プロジェクト情報のブックとリリースノートのページ）と、
// プロジェクトを区切りに持つ番号を、zip の manifest.json と archive.json に入れて返す。元のレコードが無ければ 404、アーカイブの元にならない種類なら 400
func TestExportArchiveHasTheProjectAndWhatGoesWithIt(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	result := func(step string) json.RawMessage {
		t.Helper()
		_, got := postPerform(t, s.URL, step)
		var done struct {
			OK     bool
			Result json.RawMessage
		}
		if json.Unmarshal([]byte(got), &done) != nil || !done.OK {
			t.Fatalf("perform = %s", got)
		}
		return done.Result
	}
	var project struct{ Project string }
	_ = json.Unmarshal(result(`{"action":"@matomezu/taskboard:project-add","args":{"prefix":"R","storyPrefix":"Q"}}`), &project)
	var ticket struct{ Ticket string }
	_ = json.Unmarshal(result(`{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project.Project+`","name":"t","lane":"unsorted"}}`), &ticket)
	result(`{"action":"@matomezu/taskboard:ticket-complete","args":{},"on":{"record":"` + ticket.Ticket + `"}}`)
	var written struct{ Book string }
	_ = json.Unmarshal(result(`{"action":"@matomezu/taskboard:release-note-write","args":{"ticket":"`+ticket.Ticket+`","releaseNote":{"state":"written","text":"できた"}}}`), &written)

	getOf := func(subject, id string) (int, []byte) {
		t.Helper()
		req, _ := http.NewRequest("GET", s.URL+"/api/archive?subject="+subject+"&id="+id, nil)
		req.Header.Set("Cookie", testCookie(s.URL))
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		return res.StatusCode, b
	}
	get := func(id string) (int, []byte) { t.Helper(); return getOf("@matomezu/taskboard:project", id) }
	if code, _ := getOf("@matomezu/taskboard:ticket", ticket.Ticket); code != http.StatusBadRequest {
		t.Fatalf("a ticket is not an archive root: %d", code)
	}
	if code, _ := get("nothing"); code != http.StatusNotFound {
		t.Fatalf("no project: %d", code)
	}
	code, z := get(project.Project)
	if code != http.StatusOK {
		t.Fatalf("export: %d %s", code, z)
	}
	r, err := zip.NewReader(bytes.NewReader(z), int64(len(z)))
	if err != nil {
		t.Fatal(err)
	}
	read := func(name string, v any) {
		t.Helper()
		f, err := r.Open(name)
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		if err := json.NewDecoder(f).Decode(v); err != nil {
			t.Fatal(err)
		}
	}
	var m ArchiveManifest
	read("manifest.json", &m)
	if m.Format != ArchiveFormat || m.Root.ID != project.Project {
		t.Fatalf("manifest = %+v", m)
	}
	var a ArchiveBody
	read("archive.json", &a)
	has := func(subject, id string) bool {
		return slices.ContainsFunc(a.Records, func(r ArchiveRecord) bool { return r.Subject == subject && r.ID == id })
	}
	if !has("@matomezu/taskboard:project", project.Project) || !has("@matomezu/taskboard:ticket", ticket.Ticket) {
		t.Fatalf("records = %+v", a.Records)
	}
	if !slices.ContainsFunc(a.Books, func(b engine.ArchiveBook) bool { return b.Book == written.Book }) ||
		!slices.ContainsFunc(a.Folders, func(f ArchiveRow) bool { return f.ID == written.Book }) || len(a.Pages) == 0 {
		t.Fatalf("books = %+v, folders = %d, pages = %d", a.Books, len(a.Folders), len(a.Pages))
	}
	if !slices.ContainsFunc(a.Counters, func(c storage.Counter) bool { return c.Scope == project.Project }) {
		t.Fatalf("counters = %+v", a.Counters)
	}
	// 書き出した zip は、そのまま下見に上げられる（同じプロジェクトが在るので入れ替え）
	req, _ := http.NewRequest("POST", s.URL+"/api/archive/preview", bytes.NewReader(z))
	req.Header.Set("Cookie", testCookie(s.URL))
	req.Header.Set("Content-Type", octetStream)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var got struct {
		OK      bool
		Reason  string
		Preview struct {
			Replaces   bool
			Importable bool
			Counts     map[string]int
		}
	}
	if err := json.NewDecoder(res.Body).Decode(&got); err != nil {
		t.Fatal(err)
	}
	if !got.OK || !got.Preview.Replaces || !got.Preview.Importable || got.Preview.Counts["@matomezu/taskboard:ticket"] != 1 {
		t.Fatalf("preview = %+v", got)
	}
}
