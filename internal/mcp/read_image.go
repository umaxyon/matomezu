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

var readImageDescription = "See an image: give page, the id of a page, or image, the id of an image (an asset) that a page or a record you can read points at (such as the images of an answer in an answer receipt). " +
	"A page that shows one image (an image page; where image pages are is told by the system folders in actions) answers its image; any other page you can read is drawn as it prints (its background too; no notes, marks or selection) and answered as a picture: " +
	"the whole page shrunk into one picture, or, with area, only that part of the page (in the page's own pixels, as read_page's placed gives them), enlarged by scale. " +
	"Use it only when you need to see what the image shows (such as to read its text, draw it as shapes, or check how a page looks as a whole: lines crossing, overlaps, balance): an image is heavy, and read_page already tells the size, colors and cut texts. " +
	"Drawing a page takes a few seconds. " +
	"It answers width and height (the image's own size in pixels, or the drawn picture's) and sent (the size of the image given here, smaller when it is large), then the image itself; an SVG is given as its text instead (svg), with no image. " +
	"Refused with bad-args (not one of page and image, area or scale with image, or a bad area or scale), no-page (no such page you can read), no-image (the image page's image is gone, or no page or record you can read points at the image), " +
	"too-large (too large to open, area × scale over " + strconv.Itoa(aiwire.AIImageEdge) + " pixels wide or high, or an SVG over " + strconv.Itoa(maxAnswer) + " characters), cannot-read (the image cannot be opened to make it smaller), " +
	"no-browser (no Chrome or Edge on this computer to draw with; tell the user to install Microsoft Edge or Google Chrome), cannot-draw (the page cannot be drawn: its kind of page does not draw as it prints, or a plugin it needs cannot be added) and not-drawn (the drawing did not finish)."

var readImageSchema = map[string]any{
	"type": "object",
	"properties": map[string]any{
		"page":  map[string]any{"type": "string", "minLength": 1, "description": "The page's id (an image page answers its image; any other page is drawn)."},
		"image": map[string]any{"type": "string", "minLength": 1, "description": "The image's id (an asset)."},
		"area": map[string]any{
			"type":        "object",
			"description": "With page: draw only this part of the page, in the page's own pixels from its top-left (as read_page's placed gives them; a page drawn on many sheets counts from its first sheet's top-left). It is drawn even on an image page.",
			"properties": map[string]any{
				"x": map[string]any{"type": "number"}, "y": map[string]any{"type": "number"},
				"w": map[string]any{"type": "number", "description": "Above 0."}, "h": map[string]any{"type": "number", "description": "Above 0."},
			},
			"required":             []string{"x", "y", "w", "h"},
			"additionalProperties": false,
		},
		"scale": map[string]any{"type": "number", "maximum": aiwire.DrawMaxScale, "description": "With area: how much the part is enlarged (1 without it)."},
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
	area, hasArea := args["area"].(map[string]any)
	scale, hasScale := args["scale"].(float64)
	if (hasArea || hasScale) && asset != "" {
		return "bad-args: area and scale go with page, not with image", false
	}
	if hasScale && !hasArea {
		return "bad-args: scale goes with area", false
	}
	path := "api/ai/pages/" + url.PathEscape(page) + "/image"
	if hasArea {
		var n [4]float64
		for i, k := range []string{"x", "y", "w", "h"} {
			n[i], _ = area[k].(float64) // 要ることと数であることは inputSchema が確かめる
		}
		if !(n[2] > 0) || !(n[3] > 0) {
			return "bad-args: area's w and h must be more than 0", false
		}
		if !hasScale {
			scale = 1
		}
		// 上限は inputSchema の maximum が確かめる（0 より大きいことは inputSchema に書けない）
		if !(scale > 0) {
			return "bad-args: scale must be more than 0", false
		}
		if n[2]*scale > aiwire.AIImageEdge || n[3]*scale > aiwire.AIImageEdge {
			return "too-large: area × scale is over " + strconv.Itoa(aiwire.AIImageEdge) + " pixels wide or high: cut a smaller part or lower scale", false
		}
		q := url.Values{}
		q.Set("area", strconv.FormatFloat(n[0], 'f', -1, 64)+","+strconv.FormatFloat(n[1], 'f', -1, 64)+","+strconv.FormatFloat(n[2], 'f', -1, 64)+","+strconv.FormatFloat(n[3], 'f', -1, 64))
		q.Set("scale", strconv.FormatFloat(scale, 'f', -1, 64))
		path += "?" + q.Encode()
	}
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
		case aiwire.ImageMissing:
			if asset != "" {
				return "no-image: the image cannot be found", false
			}
			return "no-image: the page's image cannot be found", false
		case aiwire.ImageTooLarge:
			return "too-large: the image is too large to open", false
		case aiwire.ImageUnread:
			return "cannot-read: the image cannot be opened to make it smaller", false
		case aiwire.ImageNoBrowser:
			return "no-browser: there is no Chrome or Edge on this computer to draw the page with; tell the user to install Microsoft Edge or Google Chrome", false
		case aiwire.ImageCannotDraw:
			return "cannot-draw: the page cannot be drawn (its kind of page does not draw as it prints, or a plugin it needs cannot be added)", false
		case aiwire.ImageNotDrawn:
			return "not-drawn: the drawing did not finish; try again later", false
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
