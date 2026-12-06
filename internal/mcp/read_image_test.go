package mcp

import (
	"testing"
)

// readImageCall は、read_image を page で呼んだ答えの中身（文と、あれば画像）と、失敗したか
func readImageCall(t *testing.T, page string) ([]any, bool) {
	t.Helper()
	got := talk(t, &fakeAPI{}, `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"read_image","arguments":{"page":"`+page+`"}}}`)
	r := got[0]["result"].(map[string]any)
	return r["content"].([]any), r["isError"].(bool)
}

// 画像は、大きさの文のあとに画像で渡す。SVG は文字だけ。画像の無いページと無いページは断り（失敗にしない）
func TestReadImage(t *testing.T) {
	content, failed := readImageCall(t, "img")
	if failed || len(content) != 2 {
		t.Fatalf("image = %v (%v)", content, failed)
	}
	if text := content[0].(map[string]any)["text"]; text != `{"height":1500,"mime":"image/png","sent":{"height":784,"width":1568},"width":3000}` {
		t.Errorf("text = %v", text)
	}
	if img := content[1].(map[string]any); img["type"] != "image" || img["data"] != "UE5H" || img["mimeType"] != "image/png" {
		t.Errorf("image block = %v", img)
	}
	content, _ = readImageCall(t, "svg")
	if len(content) != 1 || content[0].(map[string]any)["text"] != `{"height":4,"mime":"image/svg+xml","svg":"<svg/>","width":8}` {
		t.Errorf("svg = %v", content)
	}
	for page, want := range map[string]string{
		"doc":         "no-image: the page shows no image",
		"none":        "no-page: there is no page none you can read",
		"unsure":      "no-image: the page's image cannot be found",
		"several":     "no-image: the page's image cannot be found",
		"too-large":   "too-large: the image is too large to open",
		"cannot-read": "cannot-read: the image cannot be opened to make it smaller",
		"long-svg":    "too-large: the SVG is over 60000 characters",
	} {
		content, failed := readImageCall(t, page)
		if failed || len(content) != 1 || content[0].(map[string]any)["text"] != want {
			t.Errorf("%s = %v (%v)", page, content, failed)
		}
	}
}

// read_image を引数 args（JSON）で呼んだ答えの中身と、失敗したか
func readImageWith(t *testing.T, args string) ([]any, bool) {
	t.Helper()
	got := talk(t, &fakeAPI{}, `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"read_image","arguments":`+args+`}}`)
	r := got[0]["result"].(map[string]any)
	return r["content"].([]any), r["isError"].(bool)
}

// image（アセットの id）でも見られる。AI が読める物が指さない画像は断る。page と image はどちらか 1 つ
func TestReadImageByAsset(t *testing.T) {
	content, failed := readImageWith(t, `{"image":"a1"}`)
	if failed || len(content) != 2 || content[0].(map[string]any)["text"] != `{"height":5,"mime":"image/png","sent":{"height":5,"width":10},"width":10}` {
		t.Fatalf("image = %v (%v)", content, failed)
	}
	for args, want := range map[string]string{
		`{"image":"unseen"}`:          "no-image: no page or record you can read points at image unseen",
		`{}`:                          "bad-args: give page or image (one of them)",
		`{"page":"img","image":"a1"}`: "bad-args: give page or image (one of them)",
	} {
		content, failed := readImageWith(t, args)
		if failed || len(content) != 1 || content[0].(map[string]any)["text"] != want {
			t.Errorf("%s = %v (%v)", args, content, failed)
		}
	}
}
