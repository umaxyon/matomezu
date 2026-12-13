package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
)

// 書き込みで新しく指したページは、常駐が持つ書庫の全部で確かめる（アクションが要るブックの外（画像のフォルダなど）のページを指してもよく、どこにも無いページは断る）
func TestPerformChecksDrawnFromPagesInTheWholeLibrary(t *testing.T) {
	t.Parallel()
	_, h := joinWorld(t, joinStore(t))
	page := firstPageOfNewBook(t, h)
	// 画像のフォルダの画像のページ（スクラップが指すページを置いたブックの外）
	got, err := h.ImportAsset(rasterBytes(t, "png", 3, 3))
	if err != nil {
		t.Fatal(err)
	}
	args, _ := json.Marshal(map[string]any{"folder": imagesFolder(t, h), "type": "@matomezu/image:image", "fields": map[string]any{"asset": got.Asset, "width": 3, "height": 3}})
	out, err := h.Perform(performOne("@matomezu/base:page-create", args, nil))
	var made struct{ Page string }
	if err != nil || !out.OK || json.Unmarshal(out.Result, &made) != nil {
		t.Fatalf("page-create: %v %+v", err, out)
	}
	other := made.Page
	place := func(to string) (Performed, error) {
		props := map[string]any{"page": to, "area": map[string]any{"x": 0, "y": 0, "w": 100, "h": 100}, "scale": 1}
		args, _ := json.Marshal(map[string]any{"item": "@matomezu/scrap:shape-scrap-box", "props": props})
		return h.Perform(performOne("@matomezu/paper:item-place", args, &engine.On{Page: page}))
	}
	if out, err := place(other); err != nil || !out.OK {
		t.Fatalf("a page outside the book: %v %+v", err, out)
	}
	if out, err := place(strings.Repeat("d", 8) + "-0000-4000-8000-000000000000"); err != nil || out.OK || !strings.Contains(out.Detail, "which is not in the library") {
		t.Fatalf("a page that is nowhere: %v %+v", err, out)
	}
}
