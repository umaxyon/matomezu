package server

// 郵便添付: 書庫の物をまとめて（carry_pack.go）、レターに添えてほかのホストへ運び（peer_carry_file.go）、受けたホストが書庫に置くまで。
// 運搬ファイルは、指すレコードがある間だけ残る

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/peer"
	"github.com/umaxyon/matomezu/internal/storage"
)

const (
	attachmentPlace = "@matomezu/base:mail-attachment-place"
)

// did は、h の窓の利用者が 1 つのアクションを行った結果を out に読む（断られたら落とす）
func did(t *testing.T, h *Hub, action string, args any, out any) {
	t.Helper()
	b, _ := json.Marshal(args)
	p := performOne(action, b, nil)
	p.Client = "window-1"
	done, err := h.Perform(p)
	if err != nil || !done.OK {
		t.Fatalf("%s = %+v, %v", action, done, err)
	}
	if out != nil {
		if err := json.Unmarshal(done.Result, out); err != nil {
			t.Fatal(err)
		}
	}
}

// carryRefused は、h の窓の利用者が行ったアクションが断られた答え
func carryRefused(t *testing.T, h *Hub, action string, args any) Performed {
	t.Helper()
	b, _ := json.Marshal(args)
	p := performOne(action, b, nil)
	p.Client = "window-1"
	done, err := h.Perform(p)
	if err != nil || done.OK {
		t.Fatalf("%s was not refused: %+v, %v", action, done, err)
	}
	return done
}

// chartPage は、グラフの在る作例を写したページと、その形が描くのに使う表のページの id
func chartPage(t *testing.T, h *Hub) (page, dataset string) {
	t.Helper()
	var made struct {
		Page      string `json:"page"`
		DrawsFrom []struct {
			Page string `json:"page"`
		} `json:"drawsFrom"`
	}
	did(t, h, "@matomezu/base:example-copy", map[string]any{"example": "@matomezu/drawing:compare-options"}, &made)
	return made.Page, made.DrawsFrom[0].Page
}

func imagePage(t *testing.T, h *Hub) (page, asset string) {
	t.Helper()
	info, err := h.ImportAsset(rasterBytes(t, "png", 7, 5))
	if err != nil {
		t.Fatal(err)
	}
	var made struct {
		Page string `json:"page"`
	}
	did(t, h, "@matomezu/base:page-create", map[string]any{"folder": imagesFolder(t, h), "type": "@matomezu/image:image", "title": "写真",
		"fields": map[string]any{"asset": info.Asset, "width": info.Width, "height": info.Height}}, &made)
	return made.Page, info.Asset
}

// packed は、物 entry をまとめた札
func packedCard(t *testing.T, h *Hub, entry string) map[string]json.RawMessage {
	t.Helper()
	got, err := h.PackCarryFile(entry)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func textOf(t *testing.T, raw json.RawMessage) string {
	t.Helper()
	var s string
	if err := json.Unmarshal(raw, &s); err != nil {
		t.Fatal(err)
	}
	return s
}

// arrived は、h に届いた、題 title の手紙の id
func arrived(t *testing.T, h *Hub, title string) string {
	t.Helper()
	found := ""
	waitFor(t, "the letter "+title, func() bool {
		for id, m := range heldRecords[mailSeen](t, h, mailSubject) {
			if m.Props.Title == title {
				found = id
				return true
			}
		}
		return false
	})
	return found
}

func bodyOfPage(h *Hub, id string) string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return string(h.pages[id].body)
}

func TestAnAttachedPageIsPutInTheOtherLibraryWithWhatItDraws(t *testing.T) {
	t.Parallel()
	_, _, a, b := pairedWorlds(t)
	page, dataset := chartPage(t, a)
	card := packedCard(t, a, page)
	if !strings.Contains(string(card["together"]), "Scores of the options") {
		t.Fatalf("together = %s", card["together"])
	}
	did(t, a, outboxLetterSend, map[string]any{"addressee": b.selfHostID(), "title": "表", "body": "", "attachment": card}, nil)
	mail := arrived(t, b, "表")

	var placed struct{ Kind, ID string }
	did(t, b, attachmentPlace, map[string]any{"mail": mail}, &placed)
	body := bodyOfPage(b, placed.ID)
	if placed.Kind != "page" || body == "" || strings.Contains(body, dataset) || placed.ID == page {
		t.Fatalf("placed = %+v: %s", placed, body)
	}
	// 描くのに使う表も、新しい id で置かれ、置いたページがそれを指す
	again := packedCard(t, b, placed.ID)
	if !strings.Contains(string(again["together"]), "Scores of the options") {
		t.Fatalf("the copy does not draw the copied table: %v", again)
	}
	// 置いた写しが在る間は、もう置けない
	carryRefused(t, b, attachmentPlace, map[string]any{"mail": mail})
	// ごみ箱に入れたら、また置ける
	did(t, b, "@matomezu/base:entry-trash", map[string]any{"entry": placed.ID}, nil)
	did(t, b, attachmentPlace, map[string]any{"mail": mail}, nil)
}

func TestAnAttachedImageTravelsAndTheFileIsLentOnlyForTheEnvelope(t *testing.T) {
	t.Parallel()
	_, _, a, b := pairedWorlds(t)
	page, asset := imagePage(t, a)
	card := packedCard(t, a, page)
	file := textOf(t, card["file"])
	did(t, a, outboxLetterSend, map[string]any{"addressee": b.selfHostID(), "title": "写真", "body": "", "attachment": card}, nil)
	mail := arrived(t, b, "写真")
	if got, err := b.Asset(asset); err != nil || got == nil {
		t.Fatalf("the image did not come: %v", err)
	}
	// 書庫に置くまで、中の画像はビジターにも AI にも見えない
	if seen, err := b.VisitorSeesAsset(asset); err != nil || seen {
		t.Fatalf("a visitor sees the image: %v, %v", seen, err)
	}
	if seen, err := b.aiSeesAsset(asset); err != nil || seen {
		t.Fatalf("an AI sees the image: %v, %v", seen, err)
	}
	// 受けたあとに起動し直しても、置くまで運搬ファイルと中の画像が残る
	if _, err := NewHub(b.store, testEngine(t)); err != nil {
		t.Fatal(err)
	}
	if has, err := b.store.HasAsset(asset); err != nil || !has {
		t.Fatalf("the image is gone after a restart: %v", err)
	}
	did(t, b, attachmentPlace, map[string]any{"mail": mail}, nil)
	if pages, err := b.AssetPages(asset); err != nil || len(pages) != 1 {
		t.Fatalf("pages of the image = %v, %v", pages, err)
	}

	waitFor(t, "a stops lending", func() bool {
		a.hostQueues.mu.Lock()
		defer a.hostQueues.mu.Unlock()
		return len(a.hostQueues.lent) == 0
	})
	c, base, ok := b.peerTarget(b.entrance.Load(), a.selfHostID())
	if !ok {
		t.Fatal("b does not know where a listens")
	}
	ask := func(id, envelope string) int {
		resp, err := c.Get(base + strings.Replace(peer.CarryFilePath, "{id}", id, 1) + "?envelope=" + url.QueryEscape(envelope))
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		_, _ = io.Copy(io.Discard, resp.Body)
		return resp.StatusCode
	}
	done := a.lendAssets(delivery{toHost: b.selfHostID(), envelope: Envelope{ID: "e1", CarryFile: file}})
	if got := ask(file, "e1"); got != http.StatusOK {
		t.Fatalf("lent = %d", got)
	}
	if got := ask(file, "e2"); got != http.StatusNotFound {
		t.Fatalf("another envelope = %d", got)
	}
	if got := ask(strings.Repeat("a", 64), "e1"); got != http.StatusNotFound {
		t.Fatalf("another file = %d", got)
	}
	done()
	if got := ask(file, "e1"); got != http.StatusNotFound {
		t.Fatalf("after it was carried = %d", got)
	}
	other := a.lendAssets(delivery{toHost: "someone-else", envelope: Envelope{ID: "e3", CarryFile: file}})
	defer other()
	if got := ask(file, "e3"); got != http.StatusNotFound {
		t.Fatalf("lent to another host = %d", got)
	}
}

// 元を消しても、レターが指す間は、起動し直しても運搬ファイルと中の画像が残る。レターを消せば、次の起動で消える
func TestACarryFileStaysWhileALetterPointsAtIt(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	h, _ := hubAt(t, path)
	page, asset := imagePage(t, h)
	card := packedCard(t, h, page)
	file := textOf(t, card["file"])
	var kept struct {
		Letter string `json:"letter"`
	}
	did(t, h, "@matomezu/base:outbox-letter-keep", map[string]any{"title": "", "body": "", "attachment": card}, &kept)
	did(t, h, "@matomezu/base:entry-trash", map[string]any{"entry": page}, nil)
	did(t, h, "@matomezu/base:trash-empty", map[string]any{}, nil)

	held := func(h *Hub) (bool, bool) {
		t.Helper()
		f, err := h.store.CarryFile(file)
		if err != nil {
			t.Fatal(err)
		}
		has, err := h.store.HasAsset(asset)
		if err != nil {
			t.Fatal(err)
		}
		return f != nil, has
	}
	again, _ := hubAt(t, path)
	if f, a := held(again); !f || !a {
		t.Fatalf("after a restart: file %v, image %v", f, a)
	}
	args, _ := json.Marshal(map[string]any{})
	p := performOne("@matomezu/base:outbox-letter-remove", args, &engine.On{Record: kept.Letter})
	p.Client = "window-1"
	if out, err := again.Perform(p); err != nil || !out.OK {
		t.Fatalf("outbox-letter-remove = %+v, %v", out, err)
	}
	last, _ := hubAt(t, path)
	if f, a := held(last); f || a {
		t.Fatalf("after the letter was removed: file %v, image %v", f, a)
	}
}

// 在りもしない運搬ファイルを指すレターは、置けない
func TestALetterCannotPointAtAFileThatIsNotHere(t *testing.T) {
	t.Parallel()
	h, _ := hubAt(t, filepath.Join(t.TempDir(), "data.db"))
	page, _ := imagePage(t, h)
	card := packedCard(t, h, page)
	card["file"] = json.RawMessage(`"` + strings.Repeat("a", 64) + `"`)
	if got := carryRefused(t, h, "@matomezu/base:outbox-letter-keep", map[string]any{"title": "", "body": "", "attachment": card}); !strings.Contains(got.Detail, "not on this host") {
		t.Fatalf("refused = %+v", got)
	}
	if _, err := h.PackCarryFile("nothing"); err == nil || !strings.Contains(err.Error(), "no-entry") {
		t.Fatalf("an entry that is not there = %v", err)
	}
}

// 相手の言う事を信じない: 上限を超えた中身・名乗った id と違う中身・頭の並びが壊れた中身は受けない
func TestACarryFileFromAnotherHostIsChecked(t *testing.T) {
	t.Parallel()
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "12345") }))
	defer site.Close()
	if got, err := fetchPeerBytes(site.Client(), site.URL, 5); err != nil || string(got) != "12345" {
		t.Fatalf("within the limit = %q, %v", got, err)
	}
	if _, err := fetchPeerBytes(site.Client(), site.URL, 4); !errors.Is(err, errCarryTooLarge) {
		t.Fatalf("over the limit = %v", err)
	}
	id := strings.Repeat("a", 64)
	for _, broken := range []string{"", "[]", "{}", `{"assets":["x"]}`, `{"assets":["` + id + `","` + id + `"]}`} {
		if _, err := carryFileAssets([]byte(broken)); !errors.Is(err, errCarryBroken) {
			t.Errorf("%q = %v", broken, err)
		}
	}

	_, _, a, b := pairedWorlds(t)
	if err := a.store.PutCarryFile(storage.CarryFile{ID: id, Assets: []string{}, Bytes: []byte(`{"assets":[]}`), CreatedAt: stamp()}); err != nil {
		t.Fatal(err)
	}
	env := Envelope{ID: "e1", CarryFile: id}
	defer a.lendAssets(delivery{toHost: b.selfHostID(), envelope: env})()
	if err := b.fetchEnvelopeCarryFile(b.entrance.Load(), a.selfHostID(), env, &takenFiles{}); !errors.Is(err, errCarryOther) {
		t.Fatalf("a carry file that is not the one it told = %v", err)
	}
	if has, err := b.store.HasCarryFile(id); err != nil || has {
		t.Fatalf("kept it: %v, %v", has, err)
	}
}

// 運ぶ大きさの上限は、中身と画像の合計で見る。ちょうどなら添えられ、1 バイトでも超えれば何も置かずに断る
func TestAnAttachmentCountsItsImagesInTheLimit(t *testing.T) {
	t.Parallel()
	_, h := joinWorld(t, joinStore(t))
	page, asset := imagePage(t, h)
	packed, err := h.packedEntry(page)
	if err != nil || packed.Refused != "" {
		t.Fatalf("packed = %+v, %v", packed.Refused, err)
	}
	a, err := h.store.Asset(asset)
	if err != nil || a == nil {
		t.Fatal("no image", err)
	}
	all := len(packed.File) + len(a.Bytes)
	var not errNotCarried
	if _, err := h.packCarryFileWithin(page, all-1); !errors.As(err, &not) || not.reason != carryTooLarge {
		t.Fatalf("over the limit = %v", err)
	}
	if files, err := h.store.CarryFileAssets(); err != nil || len(files) != 0 {
		t.Fatalf("kept %v, %v", files, err)
	}
	if _, err := h.packCarryFileWithin(page, all); err != nil {
		t.Fatalf("at the limit = %v", err)
	}
}
