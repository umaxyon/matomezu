package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/storage"
)

// putNewer は、種類 subject の id のレコードを、今の定義より新しい版で書いた物として store に置く（プラグインを前の版に戻したあとの、残して使わない物）
func putNewer(t *testing.T, store storage.Storage, subject, id, body string) {
	t.Helper()
	if err := store.SetKinds([]storage.KindSpec{{Subject: subject, Version: 99}}); err != nil {
		t.Fatal(err)
	}
	if err := store.Apply(storage.Batch{Records: []storage.RecordWrite{{Subject: subject, ID: id, Body: json.RawMessage(body)}}}); err != nil {
		t.Fatal(err)
	}
}

// 今の定義と違う版で書いて使わないレコードが残っている間は、何を指すかを答えられないので、起動のときにアセットと運搬ファイルを消さない
func TestAssetsStayWhileARecordOfAnotherVersionIsKept(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	asset, file := strings.Repeat("a", 64), strings.Repeat("b", 64)
	if err := store.PutAsset(storage.Asset{ID: asset, Mime: "image/png", Width: 3, Height: 3, Bytes: rasterBytes(t, "png", 3, 3), CreatedAt: stamp()}); err != nil {
		t.Fatal(err)
	}
	if err := store.PutCarryFile(storage.CarryFile{ID: file, Assets: []string{}, Bytes: []byte(`{"assets":[]}`), CreatedAt: stamp()}); err != nil {
		t.Fatal(err)
	}
	putNewer(t, store, mailKind, "m-new", `{"image":"`+asset+`","file":"`+file+`"}`)
	joinWorld(t, store)
	if ids, err := store.AssetIDs(); err != nil || !slices.Contains(ids, asset) {
		t.Errorf("assets = %v, %v", ids, err)
	}
	if has, err := store.HasCarryFile(file); err != nil || !has {
		t.Errorf("the carry file is kept = %v, %v", has, err)
	}
}

// 今の定義と違う版で書いて使わないワークルームも在るので、そこを送り先に持つ伝言は、起動のときに消さない
func TestStartingKeepsAnnotationsSentToAWorkroomOfAnotherVersion(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	putNewer(t, store, workroomKind, "r-new", `{"id":"r-new"}`)
	note := func(id, room string) string {
		return `{"id":"` + id + `","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"` + room + `","text":"x","bubble":true,"addedAt":"2026-11-02T00:00:00.000Z","removeOnRead":false}}`
	}
	if err := store.Apply(storage.Batch{Annotations: []storage.PageBody{{Page: "p1", Body: json.RawMessage(`[` + note("c1", "r-new") + `,` + note("c2", "gone") + `]`)}}}); err != nil {
		t.Fatal(err)
	}
	_, h := joinWorld(t, store)
	if got := heldAnnotations(h, "p1"); !slices.Equal(got, []string{"c1"}) {
		t.Fatalf("held = %v", got)
	}
}

// 今の定義と違う版で書いて使わないレコードと同じ id の物を持つアーカイブは、下見で id の重なりとして断り、入れようとしても何も変えない
func TestAnArchiveWithTheIdOfARecordOfAnotherVersionIsRefused(t *testing.T) {
	t.Parallel()
	const ticket = "@matomezu/taskboard:ticket"
	_, _, z := importWorld(t)
	var id string
	a, err := readArchive(bytes.NewReader(z), int64(len(z)), newArchiveSteps(context.Background(), importSpans, &archiveStop{}, func(archiveStep) {}))
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range a.body.Records {
		if r.Subject == ticket {
			id = r.ID
		}
	}
	if id == "" {
		t.Fatal("no ticket in the archive")
	}
	store := joinStore(t)
	putNewer(t, store, ticket, id, `{"written":"by version 99"}`)
	_, h := joinWorld(t, store)
	before := stored(t, h)
	steps := func() *archiveSteps {
		return newArchiveSteps(context.Background(), importSpans, &archiveStop{}, func(archiveStep) {})
	}
	got, err := h.PreviewArchive(bytes.NewReader(z), int64(len(z)), nil, steps())
	var preview struct {
		Importable bool
		Collisions int
	}
	if err != nil || json.Unmarshal(got, &preview) != nil || preview.Importable || preview.Collisions != 1 {
		t.Errorf("preview = %+v, %v", preview, err)
	}
	var refused refusedArchive
	if err := h.ImportArchive(bytes.NewReader(z), int64(len(z)), nil, false, steps()); !errors.As(err, &refused) || refused.reason != archiveNotImportable {
		t.Errorf("import = %v", err)
	}
	other, err := store.OtherVersions()
	if err != nil || len(other) != 1 || other[0].DefVersion != 99 || string(other[0].Body) != `{"written":"by version 99"}` {
		t.Errorf("the kept record = %+v, %v", other, err)
	}
	if !reflect.DeepEqual(stored(t, h), before) {
		t.Error("the refused import changed something")
	}
}

// 読めるようになってバックヤードへ戻すブックは、workKey が指すレコードが、今の定義と違う版で書いて使わない物なら、在るとして戻す（どこにも無ければ、戻さずに完全に消す）
func TestABookOfARecordOfAnotherVersionGoesBackToItsBackyard(t *testing.T) {
	t.Parallel()
	const project = "@matomezu/taskboard:project"
	store := joinStore(t)
	putNewer(t, store, project, "k-new", `{"id":"k-new"}`)
	yard := "library-backyard-@matomezu/taskboard:project-info"
	lost := func(book, record string) string {
		return `{"entry":{"kind":"book","id":"` + book + `","workKey":{"subject":"` + project + `","id":"` + record + `"}},"from":["` + yard + `"],"after":"none","code":"W027","moved":"2026-11-02T00:00:00.000Z"}`
	}
	rows, err := store.Folders()
	if err != nil {
		t.Fatal(err)
	}
	b := storage.Batch{}
	put := func(id, body string) {
		w := storage.RowWrite{ID: id, Body: json.RawMessage(body)}
		for _, r := range rows {
			if r.ID == id {
				w.Base = r.Version
			}
		}
		b.Folders = append(b.Folders, w)
	}
	put(yard, `{"folderRole":"backyard","id":"`+yard+`","backyard":"@matomezu/taskboard:project-info","lineup":[]}`)
	put(storage.UnreadableID, `{"folderRole":"unreadable","id":"`+storage.UnreadableID+`","lineup":[`+lost("kept", "k-new")+`,`+lost("orphan", "k-gone")+`]}`)
	for _, id := range []string{"kept", "orphan"} {
		put(id, `{"folderRole":"book","id":"`+id+`","title":"`+id+`","lineup":[]}`)
		b.Entries = append(b.Entries, storage.EntryPut{ID: id, Folder: storage.UnreadableID})
	}
	if err := store.Apply(b); err != nil {
		t.Fatal(err)
	}
	_, h := joinWorld(t, store)
	h.mu.Lock()
	defer h.mu.Unlock()
	if got := string(h.folders[yard].body); !strings.Contains(got, `"id":"kept"`) || strings.Contains(got, "orphan") {
		t.Errorf("the backyard = %s", got)
	}
	if _, ok := h.folders["kept"]; !ok {
		t.Error("the book of the kept record is removed")
	}
	if _, ok := h.folders["orphan"]; ok {
		t.Error("the book of no record is not removed")
	}
}
