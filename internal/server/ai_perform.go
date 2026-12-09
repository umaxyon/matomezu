package server

// AI の perform（POST /api/ai/perform）: アクションか、アクションバルクを AI として行う

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

func (o Options) aiPerform(w http.ResponseWriter, r *http.Request) {
	// AI の頼みは、アクション 1 つ（action・args・on）か、順に行い全部通るか全部断られるアクションの並び（actions。aiwire.BulkMax まで）
	var p struct {
		Action     string              `json:"action"`
		Args       json.RawMessage     `json:"args"`
		On         *engine.On          `json:"on,omitempty"`
		Actions    []engine.BulkAction `json:"actions,omitempty"`
		TimeoutSec int                 `json:"timeoutSec,omitempty"`
		Versions   map[string]int64    `json:"versions,omitempty"`
	}
	if !readJSON(w, r, &p) {
		return
	}
	ons := []*string{}
	for _, on := range append([]*engine.On{p.On}, onsOf(p.Actions)...) {
		if on != nil {
			ons = append(ons, &on.Book, &on.Page, &on.Record)
		}
	}
	// 読んだ版のページの id も、AI に見せた先頭 8 文字から完全な id にする
	read := make([]int64, 0, len(p.Versions))
	pages := make([]string, 0, len(p.Versions))
	for id, v := range p.Versions {
		pages, read = append(pages, id), append(read, v)
	}
	for i := range pages {
		ons = append(ons, &pages[i])
	}
	if refusal := o.Hub.fullStrings(ons...); refusal != "" {
		writeJSON(w, Performed{OK: false, Reason: "ambiguous-id", Detail: refusal})
		return
	}
	var heads idHeads
	if len(p.Actions) == 0 {
		var reason, detail string
		if p.Args, reason, detail = o.Hub.fullArgs(&heads, p.Action, p.Args); reason != "" {
			writeJSON(w, Performed{OK: false, Reason: reason, Detail: detail})
			return
		}
	}
	for i := range p.Actions {
		var reason, detail string
		if p.Actions[i].Args, reason, detail = o.Hub.fullArgs(&heads, p.Actions[i].Action, p.Actions[i].Args); reason != "" {
			writeJSON(w, struct {
				Performed
				At int `json:"at"`
			}{Performed{OK: false, Reason: reason, Detail: detail}, i})
			return
		}
	}
	bulk := performOne(p.Action, p.Args, p.On)
	if len(p.Actions) > 0 {
		if p.Action != "" || len(p.Actions) > aiwire.BulkMax {
			writeJSON(w, Performed{OK: false, Reason: "bad-args", Detail: fmt.Sprintf("give action, or actions (1 to %d), not both", aiwire.BulkMax)})
			return
		}
		bulk = Perform{Actions: aiBulkActions(p.Actions)}
	}
	bulk.By, bulk.Participant, bulk.TimeoutSec = "ai", participantOf(r), p.TimeoutSec
	if len(p.Versions) > 0 {
		bulk.Versions = make(map[string]int64, len(pages))
		for i, id := range pages {
			bulk.Versions[id] = read[i]
		}
	}
	done, err := o.Hub.Perform(bulk)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if !done.OK && done.Reason == "unknown" {
		asked := p.Action
		if done.At != nil && *done.At < len(p.Actions) {
			asked = p.Actions[*done.At].Action
		}
		done.Detail += likeText(o.Hub.engine.ActionsLike(asked))
	}
	if len(p.Actions) == 0 {
		writeJSON(w, done)
		return
	}
	// 並べて頼んだときだけ、アクションごとの結果と、断られたアクションの番号を添える
	writeJSON(w, struct {
		Performed
		Results []json.RawMessage `json:"results,omitempty"`
		At      *int              `json:"at,omitempty"`
	}{done, done.Results, done.At})
}

// likeText は、無いと断ったアクション id に近いアクションの id（engine.ActionsLike）を、断りの説明に添える文（actions の ids と同じ言葉で）
func likeText(names []string) string {
	switch len(names) {
	case 0:
		return ""
	case 1:
		return "; corrected: " + names[0] + " (perform takes only the right id)"
	default:
		return "; ambiguous: " + strings.Join(names, ", ") + " (perform takes only the right id)"
	}
}

// aiBulkActions は、AI が並べたアクションの、アクション・引数・宛先・fill だけ（画面の値の id・時点・言語は AI から受けない）
func aiBulkActions(given []engine.BulkAction) []engine.BulkAction {
	out := make([]engine.BulkAction, len(given))
	for i, a := range given {
		out[i] = engine.BulkAction{Action: a.Action, Args: a.Args, On: a.On, Fill: a.Fill}
	}
	return out
}

// onsOf は、AI が並べたアクションの宛先（無い物は除く）
func onsOf(actions []engine.BulkAction) []*engine.On {
	var out []*engine.On
	for i := range actions {
		if actions[i].On != nil {
			out = append(out, actions[i].On)
		}
	}
	return out
}
