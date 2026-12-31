package server

// AI とやり取りする id の先頭 8 文字（AI に見せる id を先頭 8 文字に縮め、AI が送ってきた先頭 8 文字を完全な id に戻す）。
// 知っている id は、書庫の物（ページ・フォルダ・ブック・バインダ・エントリ・参照エントリ。ゴミ箱と読めない物のフォルダの中も）・レコード・アセット。
// 先頭 8 文字がほかの知っている id と重なる物は、縮めず、先頭 8 文字で受けても戻さずに候補を添えて断る

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strings"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// idHeadLen は、AI に見せる id の先頭の文字数
const idHeadLen = 8

// isIDHead は、s が id の先頭 8 文字の形（ちょうど 8 文字の小文字の 16 進）か
func isIDHead(s string) bool {
	if len(s) != idHeadLen {
		return false
	}
	for _, c := range s {
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
			return false
		}
	}
	return true
}

// idKnown は、知っている id 1 つ: 種類（page・folder・book・binder・entry・reference・レコードの種類の id・asset）
type idKnown struct {
	id   string
	kind string
}

// idHeads は、知っている id の、先頭 8 文字 → その先頭 8 文字を持つ id の並び（呼ぶたびに今の表から作る）
type idHeads map[string][]idKnown

// idHeads は、今の知っている id の先頭 8 文字の表（h.mu を持たずに呼ぶ）
func (h *Hub) idHeads() idHeads {
	h.mu.Lock()
	heads := h.idHeadsHeld()
	h.mu.Unlock()
	return heads
}

// idHeadsHeld は、今の知っている id の先頭 8 文字の表（h.mu を持って呼ぶ）
func (h *Hub) idHeadsHeld() idHeads {
	heads := idHeads{}
	seen := map[string]bool{}
	add := func(id, kind string) {
		if len(id) < idHeadLen || seen[id] {
			return
		}
		seen[id] = true
		heads[id[:idHeadLen]] = append(heads[id[:idHeadLen]], idKnown{id: id, kind: kind})
	}
	for id := range h.pages {
		add(id, shownPage)
	}
	for id, f := range h.folders {
		kind := shownFolder
		switch {
		case f.isBook():
			kind = shownBook
		case f.role == storage.RoleBinder:
			kind = shownBinder
		}
		add(id, kind)
		for _, r := range f.refIDs {
			add(r, "reference")
		}
	}
	for id := range h.places {
		add(id, "entry")
	}
	for kind, table := range h.recordTables {
		for id := range table {
			add(id, kind)
		}
	}
	if ids, err := h.store.AssetIDs(); err == nil {
		for _, id := range ids {
			add(id, "asset")
		}
	}
	return heads
}

// idMarkOpen・idMarkClose は、matomezu が組む文に埋めた id を囲む印（エンジンの idInText。私用領域の文字で、JSON の文字列にしても変わらない）
const (
	idMarkOpen  = "\uE000"
	idMarkClose = "\uE001"
)

// idMarked は、文の中の印で囲んだ id 1 つ
var idMarked = regexp.MustCompile(idMarkOpen + "([^" + idMarkOpen + idMarkClose + "]*)" + idMarkClose)

// idInText は、id を、常駐が組む AI に見せる文に埋める形にした物（エンジンの idInText と同じ印）
func idInText(id string) string { return idMarkOpen + id + idMarkClose }

// short は、文 s の印で囲んだ id を AI に見せる形にして印を外した文: 知っている id で先頭 8 文字がほかと重ならない物は先頭 8 文字に、ほかは完全な id に
func (heads idHeads) short(s string) string {
	return idMarked.ReplaceAllStringFunc(s, func(m string) string {
		id := m[len(idMarkOpen) : len(m)-len(idMarkClose)]
		if len(id) > idHeadLen {
			if hits := heads[id[:idHeadLen]]; len(hits) == 1 && hits[0].id == id {
				return id[:idHeadLen]
			}
		}
		return id
	})
}

// shortMarked は、文 s の印で囲んだ id を AI に見せる形にして印を外した文（印が無ければ表を作らない。h.mu を持たずに呼ぶ）
func (h *Hub) shortMarked(s string) string {
	if !strings.Contains(s, idMarkOpen) {
		return s
	}
	return h.idHeads().short(s)
}

// shortMarkedHeld は、shortMarked の、h.mu を持って呼ぶ物
func (h *Hub) shortMarkedHeld(s string) string {
	if !strings.Contains(s, idMarkOpen) {
		return s
	}
	return h.idHeadsHeld().short(s)
}

// fullMarked は、文 s の印を外し、印で囲んだ id を完全な id のまま残した文（エンドポイント(MCP)で縮めない所・ほかのホストへ渡す所）
func fullMarked(s string) string {
	if !strings.Contains(s, idMarkOpen) {
		return s
	}
	return idMarked.ReplaceAllString(s, "$1")
}

// bodyTitle は、本文の title（無ければ空）
func bodyTitle(body json.RawMessage) string {
	var b struct {
		Title string `json:"title"`
	}
	_ = json.Unmarshal(body, &b)
	return b.Title
}

// fullID は、AI が送ってきた値 s の、表 heads で引いた完全な id。s が id の先頭 8 文字の形で、知っている id の 1 つにだけ当たればその id。
// 2 つ以上に当たれば、断る文（ambiguous-id）を返す。先頭 8 文字の形でないか、どれにも当たらなければ s のまま（h.mu を持たずに呼ぶ）
func (h *Hub) fullID(heads idHeads, s string) (string, string) {
	if !isIDHead(s) {
		return s, ""
	}
	switch hits := heads[s]; len(hits) {
	case 0:
		return s, ""
	case 1:
		return hits[0].id, ""
	default:
		return s, h.ambiguousID(s, hits)
	}
}

// ambiguousID は、先頭 8 文字 head が id の並び hits に当たったときの断り ambiguous-id の説明（AI に返す英語の文）
func (h *Hub) ambiguousID(head string, hits []idKnown) string {
	return fmt.Sprintf("%q is the head of more than one id; give the full id of the one you mean: %s", head, h.knownList(hits))
}

// fullRequest は、AI の頼み r のパスの値とクエリの値のうち、id の先頭 8 文字の物を完全な id に直す（その形の値が無ければ表を作らない）。
// 2 つ以上に当たる物があれば、直さずに断る文を返す
func (h *Hub) fullRequest(r *http.Request) string {
	var heads idHeads
	full := func(v string) (string, string) {
		if !isIDHead(v) {
			return v, ""
		}
		if heads == nil {
			heads = h.idHeads()
		}
		return h.fullID(heads, v)
	}
	for _, name := range patternNames(r.Pattern) {
		v, refusal := full(r.PathValue(name))
		if refusal != "" {
			return refusal
		}
		r.SetPathValue(name, v)
	}
	q := r.URL.Query()
	changed := false
	for _, vs := range q {
		for i, v := range vs {
			f, refusal := full(v)
			if refusal != "" {
				return refusal
			}
			if f != v {
				vs[i], changed = f, true
			}
		}
	}
	if changed {
		r.URL.RawQuery = q.Encode()
	}
	return ""
}

// patternNames は、ServeMux の型 pattern の中のパスの値の名前（{id} の id。{name...} の name も）
func patternNames(pattern string) []string {
	var names []string
	for rest := pattern; ; {
		open := strings.IndexByte(rest, '{')
		if open < 0 {
			return names
		}
		end := strings.IndexByte(rest[open:], '}')
		if end < 0 {
			return names
		}
		name := strings.TrimSuffix(rest[open+1:open+end], "...")
		if name != "$" {
			names = append(names, name)
		}
		rest = rest[open+end+1:]
	}
}

// fullStrings は、AI が送ってきた値の並び（宛先の book・page・record など）のうち、id の先頭 8 文字の物を完全な id に直す（その形の値が無ければ表を作らない）。
// 2 つ以上に当たる物があれば、断る文を返す
func (h *Hub) fullStrings(values ...*string) string {
	var heads idHeads
	for _, v := range values {
		if v == nil || !isIDHead(*v) {
			continue
		}
		if heads == nil {
			heads = h.idHeads()
		}
		full, refusal := h.fullID(heads, *v)
		if refusal != "" {
			return refusal
		}
		*v = full
	}
	return ""
}

// idPathsRefusal は、アクション action の id の入る所を探す計算の error err が時間切れなら、断りの理由と説明（確かめないまま進めば、id の先頭 8 文字が黙って残るため）
func idPathsRefusal(action string, err error) (reason, detail string) {
	return timedOutRefusal("finding the ids in the args", action, err)
}

// timedOutRefusal は、アクション action を行う前の計算 what の error err が時間切れなら、断りの理由と説明（ほかの error なら空）
func timedOutRefusal(what, action string, err error) (reason, detail string) {
	if !errors.Is(err, engine.ErrTimedOut) {
		return "", ""
	}
	noteTimedOut(what+" of "+action, err)
	return engine.KindTimedOut, fmt.Sprintf("%s did not end in %d seconds; nothing was changed. A plugin may be the cause: tell the user", what, engine.ReadTimeoutSec)
}

// fullArgs は、アクション action の引数 args の中の id の先頭 8 文字を直した引数。id の入る所（engine.ActionIDPaths）の先頭 8 文字は完全な id に直し、
// ほかの所に知っている id の先頭 8 文字が丸ごと来たら、直さずに断る（full-id-needed: 黙って先頭 8 文字のまま残さない）。
// 断るときは理由（ambiguous-id か full-id-needed か、id の入る所を時間内に出せなかった timed-out）と説明を返す。直す物が無ければ args のまま
func (h *Hub) fullArgs(heads *idHeads, action string, args json.RawMessage) (json.RawMessage, string, string) {
	if len(args) == 0 || !bytesHaveIDHead(args) {
		return args, "", ""
	}
	dec := json.NewDecoder(bytes.NewReader(args))
	dec.UseNumber()
	var value any
	if dec.Decode(&value) != nil {
		return args, "", ""
	}
	if *heads == nil {
		*heads = h.idHeads()
	}
	paths, err := h.engine.ActionIDPaths(action, args)
	if reason, detail := idPathsRefusal(action, err); reason != "" {
		return args, reason, detail
	}
	if err != nil {
		return args, "", "" // 引数の形が読めない。アクションが args の検証で断る
	}
	declared := map[string]bool{}
	for _, p := range paths {
		declared[pathKey(p)] = true
	}
	changed := false
	var reason, detail string
	var walk func(v any, at []any) any
	walk = func(v any, at []any) any {
		if reason != "" {
			return v
		}
		switch x := v.(type) {
		case string:
			if !isIDHead(x) || len((*heads)[x]) == 0 {
				return x
			}
			if !declared[pathKey(at)] {
				reason, detail = "full-id-needed", fmt.Sprintf("args.%s %q is the head of an id, and this argument does not take one: if it is a text the user reads, write it in words; if it takes an id, give the full id: %s", pathText(at), x, h.knownList((*heads)[x]))
				return x
			}
			full, refusal := h.fullID(*heads, x)
			if refusal != "" {
				reason, detail = "ambiguous-id", refusal
				return x
			}
			changed = true
			return full
		case []any:
			for i, e := range x {
				x[i] = walk(e, append(append([]any(nil), at...), i))
			}
			return x
		case map[string]any:
			for k, e := range x {
				if isIDHead(k) && len((*heads)[k]) > 0 {
					reason, detail = "full-id-needed", fmt.Sprintf("the key %q in args.%s is the head of an id, but keys take only full ids; give the full id: %s", k, pathText(at), h.knownList((*heads)[k]))
					return x
				}
				x[k] = walk(e, append(append([]any(nil), at...), k))
			}
			return x
		}
		return v
	}
	value = walk(value, nil)
	if reason != "" || !changed {
		return args, reason, detail
	}
	out, err := json.Marshal(value)
	if err != nil {
		return args, "", ""
	}
	return out, "", ""
}

// bytesHaveIDHead は、JSON の文 b の中に、id の先頭 8 文字の形の文字の値かキー（"" で囲まれた 8 文字の小文字の 16 進）があるか（無ければ表も道も引かない）
func bytesHaveIDHead(b []byte) bool {
	for i := 0; i+idHeadLen+1 < len(b); i++ {
		if b[i] == '"' && b[i+idHeadLen+1] == '"' && isIDHead(string(b[i+1:i+idHeadLen+1])) {
			return true
		}
	}
	return false
}

// pathKey は、引数の中の道 p（キーか番号の並び）を比べる形にした物
func pathKey(p []any) string {
	parts := make([]string, len(p))
	for i, k := range p {
		parts[i] = fmt.Sprint(k)
	}
	return strings.Join(parts, "\x00")
}

// pathText は、引数の中の道 p の、AI に見せる形（. でつなぐ）
func pathText(p []any) string {
	return strings.ReplaceAll(pathKey(p), "\x00", ".")
}

// knownList は、知っている id の並びの、AI に見せる形（完全な id と、種類と題名。AI に見せない物は、題名だけを出さない: libraryTitle。h.mu を持たずに呼ぶ）
func (h *Hub) knownList(hits []idKnown) string {
	sorted := append([]idKnown(nil), hits...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].id < sorted[j].id })
	list := make([]string, len(sorted))
	for i, k := range sorted {
		list[i] = fmt.Sprintf("%s (%s", k.id, k.kind)
		if title := h.libraryTitle(k.kind, k.id); title != "" {
			list[i] += fmt.Sprintf(" %q", title)
		}
		list[i] += ")"
	}
	return strings.Join(list, ", ")
}

// shortenedPatterns は、エンドポイント(MCP)（/api/ai/ の口）の全部と、答えの id を先頭 8 文字に縮めるか（縮めるのは MCP 公開ツールが AI に渡す答え）。
// 参加（参加の id を MCP が覚えて送り返す）・起こす知らせ（watch）・フックの口・AI の応えを待つ物の一覧（CLI も読む）・画像・機能台帳は縮めない。
// エンドポイント(MCP)を足したら、ここに縮めるかを書く（無ければテストが落ちる）
var shortenedPatterns = map[string]bool{
	"GET /api/ai/view":                        true,
	"GET /api/ai/books":                       true,
	"GET /api/ai/books/{id}":                  true,
	"GET /api/ai/pages/{page}":                true,
	"GET /api/ai/pages/{page}/image":          false,
	"GET /api/ai/binders/{binder}/background": true,
	"GET /api/ai/pages/{page}/background":     true,
	"GET /api/ai/assets/{asset}/image":        false,
	"GET /api/ai/folder":                      true,
	"GET /" + aiwire.AwaitingPath:             false,
	"GET /" + aiwire.WatchPath:                false,
	"POST /" + aiwire.WatchAckPath:            false,
	"POST /" + aiwire.RefreshAckPath:          false,
	"GET /api/ai/records":                     true,
	"GET /api/ai/search":                      true,
	"POST /" + aiwire.TalkedPath:              false,
	"POST /" + aiwire.WorkTitlePath:           false,
	"POST /" + aiwire.RefreshDuePath:          false,
	"POST /" + aiwire.RefreshReadyPath:        false,
	"POST /" + aiwire.CompactedPath:           false,
	"POST /" + aiwire.ReloadDuePath:           false,
	"POST /" + aiwire.OpenChoicePath:          false,
	"POST /" + aiwire.WatchDuePath:            false,
	"POST /" + aiwire.HandoffDuePath:          false,
	"POST /" + aiwire.ModelPath:               false,
	"POST /" + aiwire.SubagentCallPath:        false,
	"POST /" + aiwire.PanePath:                false,
	"POST /" + aiwire.PanelPath:               false,
	"POST /" + aiwire.RepliedNoticesPath:      false,
	"POST /" + aiwire.HeardRepliesPath:        false,
	"POST /" + aiwire.OffscreenPath:           false,
	"POST /" + aiwire.ClearablePath:           false,
	"POST /" + aiwire.OpenedPath:              false,
	"POST /" + aiwire.ContextUsePath:          false,
	"POST /" + aiwire.PermissionWaitPath:      false,
	"POST /" + aiwire.ToolDeniedPath:          false,
	"POST /" + aiwire.WorktreeEditPath:        false,
	"POST /" + aiwire.RefusedPath:             false,
	"POST /api/ai/assets":                     true,
	"GET /api/ai/settings":                    true,
	"GET /api/ai/catalog":                     false,
	"POST /api/ai/perform":                    true,
	"POST /api/ai/show":                       true,
	"GET /api/ai/join-rules":                  false,
	"POST /api/ai/join":                       false,
	"POST /api/ai/message":                    true,
	"GET /api/ai/workrooms":                   true,
}

// streamedPatterns は、答えをためずに流すエンドポイント(MCP)（起こす知らせはキューに入れるときに縮める・画像は文でない）。ほかの口の答えは shortWriter が通す
var streamedPatterns = map[string]bool{
	"GET /" + aiwire.WatchPath:         true,
	"GET /api/ai/pages/{page}/image":   true,
	"GET /api/ai/assets/{asset}/image": true,
}

// shortWriter は、エンドポイント(MCP)の答えをためておき、書き終えたら、文に埋めた印の id を AI に見せる形にし（shortMarked）、
// values のときは JSON の文字の値とキーで丸ごと知っている id の物も、先頭 8 文字がほかと重ならなければ先頭 8 文字に縮めて書く ResponseWriter
type shortWriter struct {
	http.ResponseWriter
	hub    *Hub
	values bool
	code   int
	body   bytes.Buffer
}

func (s *shortWriter) WriteHeader(code int)        { s.code = code }
func (s *shortWriter) Write(b []byte) (int, error) { return s.body.Write(b) }
func (s *shortWriter) Unwrap() http.ResponseWriter { return s.ResponseWriter }

// finish は、ためた答えを、縮めて書く（印はどの答えでも。値は JSON の 200 の答えだけ）
func (s *shortWriter) finish() {
	out := s.body.Bytes()
	if bytes.Contains(out, []byte(idMarkOpen)) {
		out = []byte(s.hub.shortMarked(string(out)))
	}
	if s.values && (s.code == 0 || s.code == http.StatusOK) && strings.HasPrefix(s.Header().Get("Content-Type"), "application/json") {
		out = s.hub.shortened(out)
	}
	if s.code != 0 {
		s.ResponseWriter.WriteHeader(s.code)
	}
	_, _ = s.ResponseWriter.Write(out)
}

// shortened は、JSON の文 b の、丸ごと知っている id の文字の値とキーのうち、先頭 8 文字がほかの知っている id と重ならない物を先頭 8 文字に縮めた文（ほかは変えない）
func (h *Hub) shortened(b []byte) []byte {
	var heads idHeads
	var out []byte
	last := 0
	for i := 0; i < len(b); i++ {
		if b[i] != '"' {
			continue
		}
		end := i + 1
		for end < len(b) && b[end] != '"' {
			if b[end] == '\\' {
				end++
			}
			end++
		}
		if end >= len(b) {
			break
		}
		if s := string(b[i+1 : end]); isLongID(s) {
			if heads == nil {
				heads = h.idHeads()
			}
			if hits := heads[s[:idHeadLen]]; len(hits) == 1 && hits[0].id == s {
				out = append(append(out, b[last:i+1]...), s[:idHeadLen]...)
				last = end
			}
		}
		i = end
	}
	if out == nil {
		return b
	}
	return append(out, b[last:]...)
}

// isLongID は、s が縮める形の id（uuid か、アセットの 64 文字の 16 進）か
func isLongID(s string) bool {
	switch len(s) {
	case 36:
		for i, c := range s {
			if i == 8 || i == 13 || i == 18 || i == 23 {
				if c != '-' {
					return false
				}
			} else if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
				return false
			}
		}
		return true
	case 64:
		for _, c := range s {
			if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
				return false
			}
		}
		return true
	}
	return false
}
