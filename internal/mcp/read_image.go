package mcp

// read_image: 画像のページの画像か、AI が読める物（ページ・レコード）が指す画像（アセットの id）を AI に見せる（頼んだときだけ。重いので read_page には付けない）。
// 常駐が AI の読める大きさに縮めた画像を、文（大きさ）のあとに画像で渡す。SVG は文字で渡す

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

var readImageDescription = "See an image: give page, the id of an image page (where image pages are is told by the system folders in actions; see read_folder or read_book), or image, the id of an image (an asset) that a page or a record you can read points at (such as the images of an answer in an answer receipt). " +
	"Use it only when you need to see what the image shows (such as to read its text or draw it as shapes): an image is heavy, and read_page already tells its size and title. " +
	"It answers width and height (the image's own size in pixels) and sent (the size of the image given here, smaller when it is large), then the image itself; an SVG is given as its text instead (svg), with no image. " +
	"Refused with bad-args (not one of page and image), no-page (no such page you can read), no-image (the page shows no image, or no page or record you can read points at the image), too-large (too large to open, or an SVG over " + strconv.Itoa(maxAnswer) + " characters) and cannot-read (the image cannot be opened to make it smaller)."

var readImageSchema = map[string]any{
	"type": "object",
	"properties": map[string]any{
		"page":  map[string]any{"type": "string", "minLength": 1, "description": "The image page's id."},
		"image": map[string]any{"type": "string", "minLength": 1, "description": "The image's id (an asset)."},
	},
	"additionalProperties": false,
}

// imageBlock は、MCP の答えの文のあとに足す画像（data は base64）
type imageBlock struct {
	data string
	mime string
}

func readImage(c *conn, args map[string]any) (string, bool) {
	page, _ := args["page"].(string)
	asset, _ := args["image"].(string)
	if (page == "") == (asset == "") {
		return "bad-args: give page or image (one of them)", false
	}
	path := "api/ai/pages/" + url.PathEscape(page) + "/image"
	if asset != "" {
		path = "api/ai/assets/" + url.PathEscape(asset) + "/image"
	}
	out, err := c.Get(path)
	if err != nil {
		var h *HostError
		if errors.As(err, &h) && h.Code == http.StatusNotFound {
			if asset != "" {
				return "no-image: no page or record you can read points at image " + asset, false
			}
			return "no-page: there is no page " + page + " you can read", false
		}
		return hostFailed(err)
	}
	var got struct {
		OK         bool   `json:"ok"`
		Reason     string `json:"reason"`
		Mime       string `json:"mime"`
		Width      int    `json:"width"`
		Height     int    `json:"height"`
		SentWidth  int    `json:"sentWidth"`
		SentHeight int    `json:"sentHeight"`
		Data       string `json:"data"`
		SVG        string `json:"svg"`
	}
	if err := json.Unmarshal(out, &got); err != nil {
		return "the matomezu server answered what is not an image: " + string(out), true
	}
	if !got.OK {
		switch got.Reason {
		case aiwire.ImageNone:
			return "no-image: the page shows no image", false
		case aiwire.ImageUnsure, aiwire.ImageMissing, aiwire.ImageSeveral:
			if asset != "" {
				return "no-image: the image cannot be found", false
			}
			return "no-image: the page's image cannot be found", false
		case aiwire.ImageTooLarge:
			return "too-large: the image is too large to open", false
		case aiwire.ImageUnread:
			return "cannot-read: the image cannot be opened to make it smaller", false
		}
		return got.Reason, false
	}
	if got.SVG != "" {
		if utf8.RuneCountInString(got.SVG) > maxAnswer {
			return tooLargeSVG, false
		}
		return answerText(map[string]any{"mime": got.Mime, "width": got.Width, "height": got.Height, "svg": got.SVG}), false
	}
	c.image = &imageBlock{data: got.Data, mime: got.Mime}
	return answerText(map[string]any{"mime": got.Mime, "width": got.Width, "height": got.Height, "sent": map[string]int{"width": got.SentWidth, "height": got.SentHeight}}), false
}

var tooLargeSVG = "too-large: the SVG is over " + strconv.Itoa(maxAnswer) + " characters"

// answerText は、read_image の答えの文（JSON。SVG の < > をそのまま読めるよう、HTML のための書き換えをしない）
func answerText(v any) string {
	var b strings.Builder
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
	return strings.TrimSuffix(b.String(), "\n")
}
