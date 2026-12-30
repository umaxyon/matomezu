package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
	"github.com/umaxyon/matomezu/internal/storage"
)

// failingStore は、fail の間、アクションとインポートの書き込みを最後まで行わずに失敗する置き場
type failingStore struct {
	storage.Storage
	fail bool
}

func (s *failingStore) Apply(b storage.Batch) error {
	if !s.fail {
		return s.Storage.Apply(b)
	}
	// 最後の物だけ版がぶつかる書き込みにして、置き場にも途中まで書かせる
	b.Folders = append(slices.Clone(b.Folders), storage.RowWrite{ID: "missing", Body: json.RawMessage(`{}`), Base: 7})
	return s.Storage.Apply(b)
}

// importWorld は、チケット 1 つのプロジェクトをエクスポートしてから、チケットをもう 1 つ足した常駐
func importWorld(t *testing.T) (hub *Hub, store *failingStore, archive []byte) {
	t.Helper()
	store = &failingStore{Storage: joinStore(t)}
	s, hub := joinWorld(t, store)
	perform := func(step string) json.RawMessage {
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
	_ = json.Unmarshal(perform(`{"action":"@matomezu/taskboard:project-add","args":{"name":"P","prefix":"R","storyPrefix":"Q"}}`), &project)
	add := func() {
		t.Helper()
		perform(`{"action":"@matomezu/taskboard:ticket-add","args":{"project":"` + project.Project + `","name":"t","lane":"unsorted"}}`)
	}
	add()
	var z bytes.Buffer
	if err := hub.ExportArchive(&z, "@matomezu/taskboard:project", project.Project, newArchiveSteps(context.Background(), exportSpans, &archiveStop{}, func(archiveStep) {})); err != nil {
		t.Fatal(err)
	}
	add()
	return hub, store, z.Bytes()
}

// stored は、置き場の物の全部と、常駐がメモリに持つページとフォルダの本文
func stored(t *testing.T, hub *Hub) []any {
	t.Helper()
	pages, err1 := hub.store.Pages()
	folders, err2 := hub.store.Folders()
	records, err3 := hub.store.Records()
	counters, err4 := hub.store.Counters()
	if err := errors.Join(err1, err2, err3, err4); err != nil {
		t.Fatal(err)
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	held := map[string]string{}
	for id, p := range hub.pages {
		held[id] = string(p.body)
	}
	for id, f := range hub.folders {
		held[id] = string(f.body)
	}
	return []any{pages, folders, records, counters, held}
}

func TestAFailedImportLeavesTheProjectAsItWas(t *testing.T) {
	t.Parallel()
	hub, store, z := importWorld(t)
	before := stored(t, hub)
	store.fail = true
	err := hub.ImportArchive(bytes.NewReader(z), int64(len(z)), nil, true, quietSteps())
	var refused refusedArchive
	if err == nil || errors.As(err, &refused) {
		t.Fatalf("import into a failing store = %v", err)
	}
	store.fail = false
	if !reflect.DeepEqual(stored(t, hub), before) {
		t.Fatal("a failed import changed something")
	}
	if err := hub.ImportArchive(bytes.NewReader(z), int64(len(z)), nil, true, quietSteps()); err != nil {
		t.Fatalf("the next import = %v", err)
	}
	if reflect.DeepEqual(stored(t, hub), before) {
		t.Fatal("the next import changed nothing")
	}
}

// 書き込みを始める前にやめれば何も変わらず cancelled、始めた後なら入れ終える
func TestAnImportStopsOnlyBeforeItWrites(t *testing.T) {
	t.Parallel()
	hub, _, z := importWorld(t)
	before := stored(t, hub)
	stopAt := func(step string) error {
		var steps *archiveSteps
		steps = newArchiveSteps(context.Background(), importSpans, &archiveStop{}, func(s archiveStep) {
			if s.Step == step {
				steps.stop.cancel()
			}
		})
		return hub.ImportArchive(bytes.NewReader(z), int64(len(z)), nil, true, steps)
	}
	var refused refusedArchive
	if err := stopAt(stepChecking); !errors.As(err, &refused) || refused.reason != archiveCancelled {
		t.Fatalf("import stopped while it checks = %v", err)
	}
	if !reflect.DeepEqual(stored(t, hub), before) {
		t.Fatal("a stopped import changed something")
	}
	if err := stopAt(stepWriting); err != nil {
		t.Fatalf("import stopped while it writes = %v", err)
	}
	if reflect.DeepEqual(stored(t, hub), before) {
		t.Fatal("the import wrote nothing")
	}
}

// 画面が付けた名前でインポートをやめさせる口: 頼みがインポートより先に届いても止め、書き込みを始めた後（終わった後も）は止めたと答えない
func TestCancelArchiveRequestStopsTheNamedImport(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	other, written := hub.importStops.named("other"), hub.importStops.named("written")
	written.writes = true
	for name, want := range map[string]string{"early": `{"stopped":true}`, "written": `{"stopped":false}`} {
		if code, got := send(t, "POST", s.URL+"/api/archive/cancel", `{"import":"`+name+`"}`, nil); code != 200 || strings.TrimSpace(got) != want {
			t.Fatalf("cancel %s = %d %s", name, code, got)
		}
	}
	if other.cancelled {
		t.Error("cancelled another import")
	}
	_, _, z := importWorld(t)
	code, got := send(t, "POST", s.URL+"/api/archive/import?import=early", string(z), map[string]string{"Content-Type": octetStream})
	if code != 200 || !strings.HasSuffix(strings.TrimSpace(got), `{"ok":false,"reason":"cancelled"}`) {
		t.Fatalf("an import cancelled before it came = %d %s", code, got)
	}
}

// 覚えておくやめる口の数は限る
func TestImportStopsForgetTheOldest(t *testing.T) {
	t.Parallel()
	var stops archiveStops
	first := stops.named("0")
	for i := range importStopsMax {
		stops.named(strconv.Itoa(i + 1))
	}
	if len(stops.stops) != importStopsMax || len(stops.order) != importStopsMax || stops.named("0") == first {
		t.Fatalf("%d stops, %d names", len(stops.stops), len(stops.order))
	}
}

// 中身を確かめている間に機能台帳が変わったら、読む所からやり直して、今の機能台帳で確かめた物だけを使う
func TestAnArchiveIsCheckedAgainWhenTheCatalogChanged(t *testing.T) {
	t.Parallel()
	hub, _, z := importWorld(t)
	b, err := plugin.Build("../../test/added-plugins/ex2", hub.engine.Modules())
	if err != nil {
		t.Fatal(err)
	}
	reads, changed := 0, false
	steps := newArchiveSteps(context.Background(), importSpans, &archiveStop{}, func(s archiveStep) {
		if s.Percent == 0 {
			reads++
		}
		if s.Percent < 5 || changed {
			return
		}
		changed = true
		if _, err := hub.engine.UseFor([]*plugin.Bundle{b}, json.RawMessage(`{}`), nil, nil); err != nil {
			t.Error(err)
		}
	})
	uses := 0
	err = hub.withStagedArchive(bytes.NewReader(z), int64(len(z)), nil, steps, func(s *stagedArchive) error {
		uses++
		if s.assembled != hub.engine.Assemblies() {
			t.Error("used an archive checked with another catalog")
		}
		return nil
	})
	if err != nil || uses != 1 || !changed || reads < 2 {
		t.Fatalf("err %v, uses %d, changed %v, reads %d", err, uses, changed, reads)
	}
}

// 何回かに分けてエンジンに渡す大きさのアーカイブ（1 MB を超えるレコードとページがいくつも。別の回のレコードを指す物も）も、入れて書き出せば同じ物に戻る
func TestALargeArchiveComesBackTheSame(t *testing.T) {
	t.Parallel()
	_, _, z := importWorld(t)
	a, err := readZip(z)
	if err != nil {
		t.Fatal(err)
	}
	with := func(body json.RawMessage, fields map[string]any) json.RawMessage {
		t.Helper()
		var all map[string]any
		if err := json.Unmarshal(body, &all); err != nil {
			t.Fatal(err)
		}
		maps.Copy(all, fields)
		b, err := json.Marshal(all)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	of := func(kind string) ArchiveRecord {
		return a.body.Records[slices.IndexFunc(a.body.Records, func(r ArchiveRecord) bool { return r.Subject == "@matomezu/taskboard:"+kind })]
	}
	ticket, history, book, project := of("ticket"), of("ticket-history"), a.body.Folders[0], a.body.Books[0].WorkKey.ID
	const n = 5
	for i := range n {
		id, story := fmt.Sprintf("ticket-%d", i), fmt.Sprintf("story-%d", i)
		long := strings.Repeat(strconv.Itoa(i), 1200<<10)
		at := "2026-12-26T00:00:00.000Z"
		storyBody, _ := json.Marshal(map[string]any{
			"id": story, "project": project, "number": i + 1, "name": story, "body": long, "prompt": "", "closed": false,
			"pos": map[string]int{"x": i, "y": 0}, "links": []string{}, "createdAt": at, "createdBy": map[string]string{"kind": "user"}, "updatedAt": at,
		})
		// チケットは、後ろの回で渡すストーリーを指し、履歴は、前の回で渡したチケットを指す
		a.body.Records = append(a.body.Records,
			ArchiveRecord{Subject: ticket.Subject, ID: id, DefVersion: ticket.DefVersion, Body: with(ticket.Body, map[string]any{"id": id, "number": i + 2, "body": long, "story": fmt.Sprintf("story-%d", n-1-i)})},
			ArchiveRecord{Subject: "@matomezu/taskboard:story", ID: story, Body: storyBody},
			ArchiveRecord{Subject: history.Subject, ID: "history-" + id, DefVersion: history.DefVersion, Body: with(history.Body, map[string]any{"id": "history-" + id, "ticket": fmt.Sprintf("ticket-%d", max(i-2, 0))})},
		)
		bookID, page := "book-"+id, "page-"+id
		a.body.Books = append(a.body.Books, engine.ArchiveBook{Backyard: "@matomezu/base:worker-books", WorkKey: engine.WorkKey{Subject: ticket.Subject, ID: id}, Book: bookID})
		a.body.Folders = append(a.body.Folders, ArchiveRow{ID: bookID, Body: with(book.Body, map[string]any{"id": bookID, "title": bookID, "lineup": []map[string]string{{"kind": "page", "id": page}}})})
		a.body.Pages = append(a.body.Pages, ArchiveRow{ID: page, Body: with(a.body.Pages[1].Body, map[string]any{"id": page, "title": long})})
	}
	var large bytes.Buffer
	if err := a.zip(&large, quietSteps()); err != nil {
		t.Fatal(err)
	}
	_, hub := joinWorld(t, joinStore(t))
	preview, err := hub.PreviewArchive(bytes.NewReader(large.Bytes()), int64(large.Len()), nil, quietSteps())
	if err != nil {
		t.Fatal(err)
	}
	if err := hub.ImportArchive(bytes.NewReader(large.Bytes()), int64(large.Len()), nil, false, quietSteps()); err != nil {
		var small map[string]any
		_ = json.Unmarshal(preview, &small)
		delete(small, "record")
		t.Fatalf("import = %v, preview %v", err, small)
	}
	var again bytes.Buffer
	if err := hub.ExportArchive(&again, a.manifest.Root.Subject, a.manifest.Root.ID, newArchiveSteps(context.Background(), exportSpans, &archiveStop{}, func(archiveStep) {})); err != nil {
		t.Fatal(err)
	}
	got, err := readZip(again.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	// 並びに依らない、種類と id → 中身
	things := func(b ArchiveBody) map[string]any {
		out := map[string]any{}
		put := func(key string, body json.RawMessage) {
			var v any
			if err := json.Unmarshal(body, &v); err != nil {
				t.Fatal(err)
			}
			out[key] = v
		}
		for _, r := range b.Records {
			put(r.key(), r.Body)
		}
		for _, r := range slices.Concat(b.Pages, b.Folders) {
			put(r.ID, r.Body)
		}
		for _, k := range b.Books {
			out["book "+k.Book] = k
		}
		return out
	}
	want, have := things(a.body), things(got.body)
	for key, v := range want {
		if !reflect.DeepEqual(have[key], v) {
			t.Errorf("%s came back changed", key)
		}
	}
	if len(have) != len(want) {
		t.Errorf("%d things came back of %d", len(have), len(want))
	}
	// 索引キーの値も、それぞれのレコードの物
	hub.mu.Lock()
	defer hub.mu.Unlock()
	for i := range n {
		where := fmt.Sprintf(`[{"key":"story","eq":"story-%d"}]`, n-1-i)
		found := hubSource{hub}.Find(ticket.Subject, json.RawMessage(where), true)
		id := fmt.Sprintf("ticket-%d", i)
		if _, ok := found[id]; !ok || len(found) != 1 {
			t.Errorf("%s finds %d tickets, not only %s", where, len(found), id)
		}
	}
}

// この常駐が受けない画像は、下見が枚数と、それを指すレコードのあるブックの題名を答え（入れてよいかは変えない）、抜いて入れる。
// 同じ画像がもう置いてあれば数えない
func TestAnImportLeavesOutTheImagesItDoesNotTake(t *testing.T) {
	t.Parallel()
	hub, _, z := importWorld(t)
	a, err := readZip(z)
	if err != nil {
		t.Fatal(err)
	}
	svg := []byte(`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><style>a{fill:u\72l(http://x/a)}</style></svg>`)
	id, book := sha256Hex(svg), a.body.Books[0].Book
	var title struct{ Title string }
	_ = json.Unmarshal(a.body.Folders[slices.IndexFunc(a.body.Folders, func(r ArchiveRow) bool { return r.ID == book })].Body, &title)
	receipt, _ := json.Marshal(map[string]any{
		"id": "receipt", "book": book, "workroom": "w", "title": "Q",
		"openedAt": "2026-12-26T00:00:00.000Z", "submittedAt": "2026-12-26T00:00:00.000Z",
		"pages":   []any{map[string]any{"kind": "page", "id": "p", "type": "@matomezu/question:question", "title": "Q", "paper": "@matomezu/base:a4", "orientation": "portrait", "question": "Q?", "items": []any{}}},
		"sent":    []any{map[string]any{"page": "p", "title": "Q", "images": []string{id}}},
		"answers": map[string]any{"p": map[string]any{"images": []string{id}}},
	})
	a.body.Records = append(a.body.Records, ArchiveRecord{Subject: "@matomezu/base:answer-receipt", ID: "receipt", Body: receipt})
	a.body.Assets = append(a.body.Assets, ArchiveAsset{ID: id})
	a.image = func(string) (storage.Asset, error) { return storage.Asset{ID: id, Bytes: svg}, nil }
	var out bytes.Buffer
	if err := a.zip(&out, quietSteps()); err != nil {
		t.Fatal(err)
	}
	preview := func() (got struct {
		Importable    bool
		Misfits       json.RawMessage
		LeftOutImages *leftOutImages
	}) {
		t.Helper()
		b, err := hub.PreviewArchive(bytes.NewReader(out.Bytes()), int64(out.Len()), nil, quietSteps())
		if err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(b, &got); err != nil {
			t.Fatal(err)
		}
		return got
	}
	got := preview()
	want := &leftOutImages{Count: 1, Places: []string{title.Title}}
	if title.Title == "" || !got.Importable || !reflect.DeepEqual(got.LeftOutImages, want) {
		t.Fatalf("preview = %+v (misfits %s), left out %+v, want %+v", got, got.Misfits, got.LeftOutImages, want)
	}
	if err := hub.ImportArchive(bytes.NewReader(out.Bytes()), int64(out.Len()), nil, true, quietSteps()); err != nil {
		t.Fatal(err)
	}
	if asset, err := hub.store.Asset(id); err != nil || asset != nil {
		t.Errorf("the image left out = %+v, %v", asset, err)
	}
	records, err := hub.store.Records()
	if err != nil || !slices.ContainsFunc(records, func(r storage.Record) bool { return r.ID == "receipt" }) {
		t.Errorf("the receipt is not imported (%v)", err)
	}
	if err := hub.store.PutAsset(storage.Asset{ID: id, Mime: "image/svg+xml", Width: 1, Height: 1, Bytes: svg, CreatedAt: "2026-12-26T00:00:00.000Z"}); err != nil {
		t.Fatal(err)
	}
	if got := preview(); got.LeftOutImages != nil {
		t.Errorf("with the image here already: %+v", got.LeftOutImages)
	}
}
