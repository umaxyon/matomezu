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
		"none":        "no-page: there is no page none you can read",
		"no-asset":    "no-image: the page's image cannot be found",
		"no-browser":  "no-browser: there is no Chrome or Edge on this computer to draw the page with; tell the user to install Microsoft Edge or Google Chrome",
		"cannot-draw": "cannot-draw: the page cannot be drawn (its kind of page does not draw as it prints, or a plugin it needs cannot be added)",
		"not-drawn":   "not-drawn: the drawing did not finish; try again later",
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

// 描くページは area（ページの座標）と scale で一部だけを大きく見られる。引数が違えば・大きすぎれば、常駐に頼まずに断る
func TestReadImageArea(t *testing.T) {
	for args, want := range map[string]string{
		`{"page":"doc","area":{"x":10,"y":20.5,"w":100,"h":50},"scale":2}`: `{"height":100,"mime":"image/png","sent":{"height":100,"width":200},"width":200}`,
		`{"page":"doc","area":{"x":0,"y":0,"w":10,"h":10}}`:                `{"height":100,"mime":"image/png","sent":{"height":100,"width":200},"width":200}`,
		`{"page":"doc","scale":2}`:                                         "bad-args: scale goes with area",
		`{"image":"a1","area":{"x":0,"y":0,"w":10,"h":10}}`:                "bad-args: area and scale go with page, not with image",
		`{"page":"doc","area":{"x":0,"y":0,"w":0,"h":10}}`:                 "bad-args: area's w and h must be more than 0",
		`{"page":"doc","area":{"x":0,"y":0,"w":10,"h":10},"scale":0}`:      "bad-args: scale must be more than 0",
		`{"page":"doc","area":{"x":0,"y":0,"w":10,"h":10},"scale":5}`:      "bad-args: scale must be at most 4",
		`{"page":"doc","area":{"x":0,"y":0,"w":800,"h":10},"scale":2}`:     "too-large: area × scale is over 1568 pixels wide or high: cut a smaller part or lower scale",
	} {
		content, failed := readImageWith(t, args)
		if failed || len(content) == 0 || content[0].(map[string]any)["text"] != want {
			t.Errorf("%s = %v (%v)", args, content, failed)
		}
	}
}
