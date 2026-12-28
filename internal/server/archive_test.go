package server

import (
	"archive/zip"
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// archiveAnswer は、エクスポートとインポートのHTTP レスポンス body の、答えの行と、進み具合の行と、答えの行の後ろ（エクスポートの zip）
func archiveAnswer(t *testing.T, body io.Reader) (answer []byte, steps []archiveStep, rest []byte) {
	t.Helper()
	r := bufio.NewReader(body)
	for {
		line, err := r.ReadBytes('\n')
		if err != nil {
			t.Fatalf("no answer line: %q, %v", line, err)
		}
		var step archiveStep
		if json.Unmarshal(line, &step) == nil && step.Step != "" {
			steps = append(steps, step)
			continue
		}
		rest, _ = io.ReadAll(r)
		return line, steps, rest
	}
}

// エクスポートの口は、プロジェクトと、それを消すと一緒に消える物（チケット・プロジェクト情報のブックとリリースノートのページ）と、
// プロジェクトを区切りに持つ番号を、zip の manifest.json と archive.json に入れて返す。元のレコードが無いか、アーカイブの元にならない種類なら ok: false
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
	_ = json.Unmarshal(result(`{"action":"@matomezu/taskboard:project-add","args":{"name":"P","prefix":"R","storyPrefix":"Q"}}`), &project)
	var ticket struct{ Ticket string }
	_ = json.Unmarshal(result(`{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project.Project+`","name":"t","lane":"unsorted"}}`), &ticket)
	result(`{"action":"@matomezu/taskboard:ticket-complete","args":{},"on":{"record":"` + ticket.Ticket + `"}}`)
	var written struct{ Book string }
	_ = json.Unmarshal(result(`{"action":"@matomezu/taskboard:release-note-write","args":{"ticket":"`+ticket.Ticket+`","releaseNote":{"state":"written","text":"できた"}}}`), &written)

	getOf := func(subject, id string) (bool, []byte) {
		t.Helper()
		req, _ := http.NewRequest("GET", s.URL+"/api/archive?subject="+subject+"&id="+id, nil)
		req.Header.Set("Cookie", testCookie(s.URL))
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		answer, _, z := archiveAnswer(t, res.Body)
		var got struct{ OK bool }
		_ = json.Unmarshal(answer, &got)
		return got.OK, z
	}
	get := func(id string) (bool, []byte) { t.Helper(); return getOf("@matomezu/taskboard:project", id) }
	if ok, _ := getOf("@matomezu/taskboard:ticket", ticket.Ticket); ok {
		t.Fatal("a ticket is not an archive root")
	}
	if ok, _ := get("nothing"); ok {
		t.Fatal("no project, but exported")
	}
	ok, z := get(project.Project)
	if !ok {
		t.Fatal("not exported")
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
	if b, _, _ := archiveAnswer(t, res.Body); json.Unmarshal(b, &got) != nil {
		t.Fatalf("preview answered %d: %s", res.StatusCode, b)
	}
	if !got.OK || !got.Preview.Replaces || !got.Preview.Importable || got.Preview.Counts["@matomezu/taskboard:ticket"] != 1 {
		t.Fatalf("preview = %+v", got)
	}
}

// インポートの口は、書き出した zip で、同じプロジェクトを今との差で入れ替え（ファイルに無いチケットは消える）、無いプロジェクトなら足す。
// 入れた物は索引キーで引け、プロジェクト情報のブックはバックヤードの並びに戻り、番号は今の番号と大きい方。入れ替えの在る無しが違えば断る
func TestImportArchiveReplacesAndAddsTheProject(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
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
	const ticketKind = "@matomezu/taskboard:ticket"
	var project struct{ Project string }
	_ = json.Unmarshal(result(`{"action":"@matomezu/taskboard:project-add","args":{"name":"P","prefix":"R","storyPrefix":"Q"}}`), &project)
	addTicket := func() string {
		t.Helper()
		var ticket struct{ Ticket string }
		_ = json.Unmarshal(result(`{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project.Project+`","name":"t","lane":"unsorted"}}`), &ticket)
		return ticket.Ticket
	}
	kept := addTicket()
	result(`{"action":"@matomezu/taskboard:ticket-complete","args":{},"on":{"record":"` + kept + `"}}`)
	var written struct{ Book string }
	_ = json.Unmarshal(result(`{"action":"@matomezu/taskboard:release-note-write","args":{"ticket":"`+kept+`","releaseNote":{"state":"written","text":"できた"}}}`), &written)
	req, _ := http.NewRequest("GET", s.URL+"/api/archive?subject=@matomezu/taskboard:project&id="+project.Project, nil)
	req.Header.Set("Cookie", testCookie(s.URL))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_, _, z := archiveAnswer(t, res.Body)
	res.Body.Close()
	post := func(replace string) (bool, string) {
		t.Helper()
		req, _ := http.NewRequest("POST", s.URL+"/api/archive/import?replace="+replace, bytes.NewReader(z))
		req.Header.Set("Cookie", testCookie(s.URL))
		req.Header.Set("Content-Type", octetStream)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var got struct {
			OK     bool
			Reason string
		}
		answer, steps, _ := archiveAnswer(t, res.Body)
		if err := json.Unmarshal(answer, &got); err != nil {
			t.Fatalf("import answered %d %s: %v", res.StatusCode, answer, err)
		}
		// 進み具合は戻らず、入ったら書き込みの段で終わる
		for i, s := range steps {
			if i > 0 && s.Percent < steps[i-1].Percent {
				t.Fatalf("steps = %+v", steps)
			}
		}
		if len(steps) == 0 || (got.OK && steps[len(steps)-1] != archiveStep{stepWriting, 100}) {
			t.Fatalf("steps = %+v", steps)
		}
		return got.OK, got.Reason
	}
	tickets := func() []string {
		t.Helper()
		found, err := hub.store.Find(ticketKind, storage.Query{Where: []storage.Cond{{Key: "project", Op: "eq", Value: project.Project}}})
		if err != nil {
			t.Fatal(err)
		}
		ids := []string{}
		for _, f := range found {
			ids = append(ids, f.ID)
		}
		return ids
	}
	inBackyard := func() bool {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		_, has := hub.folders[written.Book]
		return has && bytes.Contains(hub.folders["library-backyard-@matomezu/taskboard:project-info"].body, []byte(written.Book))
	}

	// 入れ替え: ファイルの後で足したチケットは消える
	rows := func() int {
		t.Helper()
		pages, err := hub.store.Pages()
		if err != nil {
			t.Fatal(err)
		}
		folders, err := hub.store.Folders()
		if err != nil {
			t.Fatal(err)
		}
		return len(pages) + len(folders)
	}
	rowsBefore := rows()
	dropped := addTicket()
	result(`{"action":"@matomezu/taskboard:ticket-complete","args":{},"on":{"record":"` + dropped + `"}}`)
	result(`{"action":"@matomezu/taskboard:release-note-write","args":{"ticket":"` + dropped + `","releaseNote":{"state":"written","text":"消える"}}}`)
	result(`{"action":"@matomezu/base:page-add","args":{"type":"@matomezu/drawing:drawing"},"on":{"book":"` + written.Book + `"}}`)
	if n := rows(); n <= rowsBefore {
		t.Fatalf("rows with the ticket to drop = %d, before %d", n, rowsBefore)
	}
	if ok, reason := post("0"); ok || reason != archiveNotImportable {
		t.Fatalf("adding a project that is here = %v %s", ok, reason)
	}
	// 窓が、入れ替える物を直していれば、下見は入れられないと答え、インポートは何も書かずに断る
	screen := listen(t, s.URL)
	next(t, screen) // hello
	lock := func(seq, records string) {
		t.Helper()
		if code, _ := send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{},"editLocks":{},"recordLocks":`+records+`,"focused":true,"seq":`+seq+`}`, nil); code != 200 {
			t.Fatalf("view = %d", code)
		}
	}
	lock("1", `{"`+ticketKind+`":["`+dropped+`"]}`)
	req, _ = http.NewRequest("POST", s.URL+"/api/archive/preview", bytes.NewReader(z))
	req.Header.Set("Cookie", testCookie(s.URL))
	req.Header.Set("Content-Type", octetStream)
	res, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	var previewed struct {
		Preview struct {
			Importable  bool
			BeingEdited bool
			Touched     any
		}
	}
	answer, _, _ := archiveAnswer(t, res.Body)
	_ = json.Unmarshal(answer, &previewed)
	res.Body.Close()
	if p := previewed.Preview; p.Importable || !p.BeingEdited || p.Touched != nil {
		t.Fatalf("preview while a ticket is edited = %+v", p)
	}
	if ok, reason := post("1"); ok || reason != archiveBeingEdited {
		t.Fatalf("replace while a ticket is edited = %v %s", ok, reason)
	}
	if got := tickets(); len(got) != 2 {
		t.Fatalf("tickets after the refused replace = %v", got)
	}
	lock("2", `{}`)
	if ok, reason := post("1"); !ok {
		t.Fatalf("replace = %s", reason)
	}
	if got := tickets(); !slices.Equal(got, []string{kept}) {
		t.Fatalf("tickets after replace = %v (dropped %s)", got, dropped)
	}
	if !inBackyard() {
		t.Fatal("the project info book is not in the backyard after replace")
	}
	// ファイルに無いページは、置き場所の行ごと消える
	if n := rows(); n != rowsBefore {
		t.Fatalf("rows after replace = %d, in the file %d", n, rowsBefore)
	}
	// 足す: 消したプロジェクトが、チケットとプロジェクト情報のブックごと戻る
	versions := func() map[string]int64 {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		out := map[string]int64{written.Book: hub.folders[written.Book].version}
		for _, id := range hub.rowsUnder(written.Book) {
			if p, ok := hub.pages[id]; ok {
				out[id] = p.version
			}
		}
		return out
	}
	before := versions()
	result(`{"action":"@matomezu/taskboard:project-close","args":{},"on":{"record":"` + project.Project + `"}}`)
	result(`{"action":"@matomezu/taskboard:project-remove","args":{},"on":{"record":"` + project.Project + `"}}`)
	if len(tickets()) != 0 || inBackyard() {
		t.Fatal("the project is not gone")
	}
	if ok, reason := post("1"); ok || reason != archiveNotImportable {
		t.Fatalf("replacing a project that is not here = %v %s", ok, reason)
	}
	if ok, reason := post("0"); !ok {
		t.Fatalf("add = %s", reason)
	}
	if got := tickets(); !slices.Equal(got, []string{kept}) {
		t.Fatalf("tickets after add = %v", got)
	}
	if !inBackyard() {
		t.Fatal("the project info book is not in the backyard after add")
	}
	// 消してから入れ直したブックとページの版は、消したときの続きから（置き場所の版とも同じ）
	after := versions()
	for id, v := range before {
		if after[id] <= v {
			t.Fatalf("version of %s after add = %d; before the removal %d", id, after[id], v)
		}
	}
	stored, _ := hub.store.Folders()
	for _, f := range stored {
		if f.ID == written.Book && f.Version != after[written.Book] {
			t.Fatalf("stored version of the book = %d; the hub has %d", f.Version, after[written.Book])
		}
	}
	// 番号は続きから
	numberOf := func(id string) float64 {
		r, _ := hub.store.Record(ticketKind, id)
		var body struct{ Number float64 }
		_ = json.Unmarshal(r.Body, &body)
		return body.Number
	}
	if next := addTicket(); numberOf(next) <= numberOf(kept) {
		t.Fatalf("the next number %v is not after %v", numberOf(next), numberOf(kept))
	}
}

// アーカイブの zip は渡したフォルダに置き、空のフォルダは断る。使い終わると残らない
func TestArchiveFileUsesTheGivenFolder(t *testing.T) {
	t.Parallel()
	if _, _, err := archiveFile(""); err != errNoTempDir {
		t.Fatalf("empty dir: %v", err)
	}
	dir := t.TempDir()
	f, drop, err := archiveFile(dir)
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Dir(f.Name()) != dir {
		t.Fatalf("file = %s; want in %s", f.Name(), dir)
	}
	drop()
	left, err := os.ReadDir(dir)
	if err != nil || len(left) != 0 {
		t.Fatalf("leftover = %v, %v", left, err)
	}
}

// エクスポートと下見のあと、一時ファイルのフォルダに zip は残らない
func TestArchiveLeavesNoTempFile(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	_, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:project-add","args":{"name":"P","prefix":"R","storyPrefix":"Q"}}`)
	var done struct {
		OK     bool
		Result struct{ Project string }
	}
	if json.Unmarshal([]byte(got), &done) != nil || !done.OK {
		t.Fatalf("perform = %s", got)
	}
	req, _ := http.NewRequest("GET", s.URL+"/api/archive?subject=@matomezu/taskboard:project&id="+done.Result.Project, nil)
	req.Header.Set("Cookie", testCookie(s.URL))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_, _, z := archiveAnswer(t, res.Body)
	res.Body.Close()
	req, _ = http.NewRequest("POST", s.URL+"/api/archive/preview", bytes.NewReader(z))
	req.Header.Set("Cookie", testCookie(s.URL))
	req.Header.Set("Content-Type", octetStream)
	res, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	archiveAnswer(t, res.Body)
	res.Body.Close()
	dir, err := hub.tempRoot()
	if err != nil {
		t.Fatal(err)
	}
	left, err := os.ReadDir(dir)
	if err != nil || len(left) != 0 {
		t.Fatalf("leftover = %v, %v", left, err)
	}
}
