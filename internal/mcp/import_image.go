package mcp

// import_image: 画像のバイト列を常駐のアセットに置く（AI の側のファイルを MCP のプロセスが読んで送るか、AI が書いた SVG の文を送る）。
// ページは作らない。置いたアセットの id を、AI が perform の page-create で画像のページに指させる

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strconv"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// assetMB は、取り込める画像の大きさの上限（aiwire.MaxAsset）を MB で書いた物（説明と断りの文に出す）
var assetMB = strconv.Itoa(aiwire.MaxAsset>>20) + "MB"

var importImageDescription = "Put an image in matomezu: path is a file on this machine (PNG, JPEG, GIF, WebP or SVG, up to " + assetMB + "), or svg is the text of an SVG you write (give one of them). " +
	"It answers asset (the image's id: the same image always has the same id), mime, width and height (in pixels). It makes no page: to show the image, " +
	"make an image page as the system folder for images tells (see the system folders in actions). Only an AI that has joined a workroom can put images (refused with not-joined). An image no page points at is deleted when matomezu starts. " +
	"Refused with too-large (over " + assetMB + ") and not-image (not an image of those kinds; an SVG with scripts is kept without them, and one whose style loads from outside is refused)."

var importImageSchema = map[string]any{
	"type": "object",
	"properties": map[string]any{
		"path": map[string]any{"type": "string", "minLength": 1, "description": "A regular image file on this machine (absolute or relative to the working directory). On Windows, shared paths are refused except for local WSL (wsl.localhost or wsl$)."},
		"svg":  map[string]any{"type": "string", "minLength": 1, "description": "The text of an SVG (a document whose root is an svg element)."},
	},
	"additionalProperties": false,
}

func importImage(api caller, args map[string]any) (string, bool) {
	path, _ := args["path"].(string)
	svg, _ := args["svg"].(string)
	if (path == "") == (svg == "") {
		return "bad-args: give path or svg (one of them)", false
	}
	body := []byte(svg)
	if path != "" {
		b, refusal := readImageFile(path)
		if refusal != "" {
			return refusal, false
		}
		body = b
	}
	if len(body) > aiwire.MaxAsset {
		return tooLargeImage, false
	}
	out, err := api.Post("api/ai/assets", Bytes(body))
	if err != nil {
		return hostFailed(err)
	}
	var put struct {
		OK     bool   `json:"ok"`
		Reason string `json:"reason"`
		Detail string `json:"detail"`
		Asset  string `json:"asset"`
		Mime   string `json:"mime"`
		Width  int    `json:"width"`
		Height int    `json:"height"`
	}
	if err := json.Unmarshal(out, &put); err != nil {
		return "the matomezu server answered what is not an asset: " + string(out), true
	}
	switch {
	case put.OK:
		b, _ := json.Marshal(map[string]any{"asset": put.Asset, "mime": put.Mime, "width": put.Width, "height": put.Height})
		return string(b), false
	case put.Reason == aiwire.AssetTooLarge:
		return tooLargeImage, false
	case put.Reason == aiwire.AssetNotImage:
		return "not-image: it is not a PNG, JPEG, GIF, WebP or SVG image that can be read (an SVG whose style loads from outside is not taken either)", false
	}
	return refusalText(put.Reason, put.Detail), false
}

var tooLargeImage = "too-large: the image is larger than " + assetMB

// readImageFile は、path のファイルの中身（上限を超えるか読めなければ、AI に返す断りの 1 行）
func readImageFile(path string) ([]byte, string) {
	path, err := imageFilePath(path)
	if err != nil {
		return nil, "cannot-read: " + err.Error()
	}
	st, err := os.Stat(path)
	if err != nil {
		return nil, "cannot-read: " + err.Error()
	}
	if refusal := imageFileRefusal(path, st); refusal != "" {
		return nil, refusal
	}
	f, err := os.OpenFile(path, os.O_RDONLY|imageOpenFlags, 0)
	if err != nil {
		return nil, "cannot-read: " + err.Error()
	}
	defer f.Close()
	if st, err := f.Stat(); err != nil {
		return nil, "cannot-read: " + err.Error()
	} else if refusal := imageFileRefusal(path, st); refusal != "" {
		return nil, refusal
	}
	b, err := io.ReadAll(io.LimitReader(f, aiwire.MaxAsset+1))
	if err != nil {
		return nil, "cannot-read: " + err.Error()
	}
	return b, ""
}

// 開くまでに別の物に替わることがあるので、開いたファイルも同じ条件で確かめる
func imageFileRefusal(path string, st os.FileInfo) string {
	switch {
	case st.IsDir():
		return fmt.Sprintf("cannot-read: %s is a directory", path)
	case !st.Mode().IsRegular():
		return fmt.Sprintf("cannot-read: %s is not a regular file", path)
	case st.Size() > aiwire.MaxAsset:
		return tooLargeImage
	}
	return ""
}
