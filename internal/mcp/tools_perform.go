package mcp

// アクションを行う MCP 公開ツールと画面に出す MCP 公開ツール: perform・show（MCP 公開ツールの並びは tools.go）

import (
	"encoding/json"
	"fmt"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// performOnSchema は perform の on の形（アクション 1 つでも、actions の 1 つでも同じ）
var performOnSchema = map[string]any{
	"type":        "object",
	"description": "What the action is done on: the book, for an action whose target is book (or a binder that is not in a book, to add, duplicate, move, remove or change the pages in it); the page, for an action whose target is page or annotations (the page's id alone; no book: for annotations, the page the annotation is on); the record and its subject, for an action whose target is annotations when the annotation is on a record (read_records answers a record's annotations); the book, for an action whose target is annotations when the annotation is on a book or a binder not in a book itself (read_book and read_folder answer them as bookAnnotations); the record, for an action whose target is a subject listed in actions (subjects). Leave on out to make a new record.",
	"properties": map[string]any{
		"book":    map[string]any{"type": "string", "description": "The book's id, or the id of a binder that is not in a book (see read_folder)."},
		"page":    map[string]any{"type": "string", "description": "The page's id (see read_book or view)."},
		"record":  map[string]any{"type": "string", "description": "The record's id."},
		"subject": map[string]any{"type": "string", "description": "With record, for an annotation action on a record's annotations (such as a note on a ticket): the record's subject id. Only for annotation actions."},
	},
	"additionalProperties": false,
}

// fillSchema は actions の 1 つの fill の形（行う前に、前のアクションの結果を args か on に入れる）
var fillSchema = map[string]any{
	"type":        "array",
	"minItems":    1,
	"description": "Before this action is done, put what an earlier action of this list returned into its args or on. Each: result, the number of that action (counted from 0, before this one); path, where in its result (keys joined by dots, a number for a place in a list; without it, the whole result), such as page for {\"page\": …}; into, where to put it: args. and the place in args (keys joined by dots; the places on the way are made), or on.book, on.page or on.record (an id; on.record keeps the on.subject written for this action). For example {\"into\": \"on.page\", \"result\": 0, \"path\": \"page\"} does this action on the page action 0 made.",
	"items": map[string]any{
		"type": "object",
		"properties": map[string]any{
			"into":   map[string]any{"type": "string", "minLength": 1},
			"result": map[string]any{"type": "integer", "minimum": 0},
			"path":   map[string]any{"type": "string"},
		},
		"required":             []string{"into", "result"},
		"additionalProperties": false,
	},
}

// performSchema は perform の受ける形
var performSchema = map[string]any{
	"type": "object",
	"properties": map[string]any{
		"action": map[string]any{"type": "string", "description": "The action's id (see actions)."},
		"args":   map[string]any{"type": "object", "description": "The action's arguments, matching its args in actions."},
		"on":     performOnSchema,
		"actions": map[string]any{
			"type":        "array",
			"minItems":    1,
			"maxItems":    aiwire.BulkMax,
			"description": "In place of action, args and on: actions to perform in this order, all done or none (if one is refused, nothing changes). Each sees what the ones before it changed, and with fill takes what an earlier one returned (such as the id of what it made).",
			"items": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"action": map[string]any{"type": "string", "description": "The action's id."},
					"args":   map[string]any{"type": "object", "description": "The action's arguments."},
					"on":     performOnSchema,
					"fill":   fillSchema,
				},
				"required":             []string{"action", "args"},
				"additionalProperties": false,
			},
		},
		"versions": map[string]any{
			"type":                 "object",
			"description":          "The versions of the pages you read (page id → the version read_page, read_background or read_book answered, or that an earlier perform answered in versions). An action that changes a page you give here is refused (page-changed), with nothing changed, when someone changed that page after you read it. An action that changes the text of a page (not one this perform added) needs that page here, and is refused (version-needed) without it.",
			"additionalProperties": map[string]any{"type": "integer", "minimum": 0},
		},
		"timeoutSec": map[string]any{"type": "integer", "minimum": 1, "maximum": aiwire.PerformTimeoutMax, "description": fmt.Sprintf("How many seconds to wait for the action (%d without it). Give more (up to %d) only for an action you know is heavy; an action that takes longer is stopped and refused with nothing changed.", aiwire.PerformTimeoutDefault, aiwire.PerformTimeoutMax)},
	},
	"additionalProperties": false,
}

const performDescription = "Perform an action listed by actions, as the user would on the screen: the change appears at once on screens showing that book. " +
	"Returns the action's result (such as the id of what it made), with a notice on the next line when the action changed something else you should know (such as positions), or why it was refused. " +
	"With actions, returns the results as a JSON array in the same order, or why it was refused and which action (counted from 0). " +
	"When it changed pages, a line versions: follows the result, with the pages' new versions (page id → version): give them in versions to change those pages again without reading them again."

// showSchema は show の受ける形
var showSchema = map[string]any{
	"type": "object",
	"properties": map[string]any{
		"book":  map[string]any{"type": "string", "description": "The book's id (give book, page or both)."},
		"page":  map[string]any{"type": "string", "description": "The page to show: of that book; alone, a page of any book or one that is not in a book (a page in a binder that is not in a book opens that binder at the page)."},
		"stage": map[string]any{"type": "string", "description": "The id of the stage to show it on (see view). Without it, the current stage."},
		"split": map[string]any{"type": "boolean", "description": "Split that stage and show the book on the new stage at its right."},
		"mode": map[string]any{
			"type":        "string",
			"enum":        []string{"edit", "print-preview"},
			"description": "print-preview shows its pages as the sheets they print on (a book with pages; the user only looks, nothing can be changed there; books only): only the page given in page, or only the pages of the binder given in binder, or else all of them. Without it, edit.",
		},
		"binder": map[string]any{"type": "string", "description": "With mode print-preview: a binder of the book (see read_book), to show only its pages. Without book, the book that has it."},
	},
	"additionalProperties": false,
}

const showDescription = "Show a book, or a page that is not in a book, on the user's screen, in the matomezu window focused last: a book screen that already shows the book becomes the current screen; otherwise the book opens in a new book screen, which becomes the current screen (a window keeps three screens, not counting the screens open since the window opened, such as the control center: opening one more closes, among the screens not seen, the one made current longest ago; a book screen closed so loses its zoom, position and selection). With stage or split, the book opens on that stage instead, replacing what is open there. " +
	"When no window is open, a browser opens matomezu first (this can take some seconds). " +
	"A plugin can turn show off for AIs (such as the user's workflow): then it is refused with mail-instead, and you tell the user where to look with a mail (@matomezu/base:mail-send with to), even when the user asked you to show it."

func perform(api caller, args map[string]any) (string, bool) {
	bulk, _ := args["actions"].([]any)
	if _, one := args["action"]; one == (len(bulk) > 0) {
		return "bad-args: give action (with args), or actions, not both", false
	}
	out, err := api.Post("api/ai/perform", args)
	if err != nil {
		return hostFailed(err)
	}
	var done struct {
		OK      bool              `json:"ok"`
		Reason  string            `json:"reason"`
		Detail  string            `json:"detail"`
		Result  json.RawMessage   `json:"result"`
		Results []json.RawMessage `json:"results"`
		At      *int              `json:"at"`
		Notice  string            `json:"notice"` // AI への知らせ（可変ページの中身をずらして位置が変わったなど）
		// Versions は、書いたページの新しい版（結果の次の行に versions: で添える）
		Versions map[string]int64 `json:"versions"`
	}
	if err := json.Unmarshal(out, &done); err != nil {
		return string(out), true
	}
	if !done.OK {
		text := refusalText(done.Reason, done.Detail)
		if len(bulk) > 0 && done.At != nil && *done.At >= 0 && *done.At < len(bulk) {
			text = fmt.Sprintf("action %d: %s", *done.At, text)
		}
		return text, false
	}
	result := string(done.Result)
	if len(bulk) > 0 {
		b, _ := json.Marshal(done.Results)
		result = string(b)
	}
	// 書いたページの新しい版と知らせは、結果の次の行に添える
	if len(done.Versions) > 0 {
		b, _ := json.Marshal(done.Versions)
		result += "\nversions: " + string(b)
	}
	if done.Notice != "" {
		return result + "\n" + done.Notice, false
	}
	return result, false
}

func show(api caller, args map[string]any) (string, bool) {
	out, err := api.Post("api/ai/show", args)
	if err != nil {
		return hostFailed(err)
	}
	var done struct {
		OK     bool   `json:"ok"`
		Opened bool   `json:"opened"`
		Reason string `json:"reason"`
		Detail string `json:"detail"`
		URL    string `json:"url"`
	}
	if err := json.Unmarshal(out, &done); err != nil {
		return string(out), true
	}
	switch {
	case done.OK && done.Opened:
		return "shown in a browser window opened for it", false
	case done.OK:
		return "shown", false
	case done.Reason == "no-browser":
		return "no-browser: could not open a browser (" + done.Detail + "); ask the user to open " + done.URL + " and call show again", false
	case done.Reason == "no-book":
		return "no-book: there is no book with that id (see list_books); give book or page", false
	case done.Reason == "no-page":
		return "no-page: no such page, or not a page of that book", false
	case done.Reason == "no-print-preview":
		return "no-print-preview: only a book has a print preview", false
	case done.Reason == "no-binder":
		return "no-binder: no such binder in a book, or not a binder of that book", false
	case done.Reason == "binder-edit":
		return "binder-edit: binder is given only with mode print-preview", false
	case done.Reason == "no-window":
		return "no-window: no matomezu window connected; ask the user to open " + done.URL + " and call show again", false
	case done.Reason == "no-stage":
		return "no-stage: the window has no stage with that id (see view)", false
	case done.Reason == "no-split":
		return "no-split: the window cannot split more; give the stage to show it on instead (see view)", false
	}
	return refusalText(done.Reason, done.Detail), false
}
