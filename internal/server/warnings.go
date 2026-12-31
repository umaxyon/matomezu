package server

// warning を 1 か所に集める: 定義の warning（エンジンが台帳アセンブルで見つけたもの）・warning のあるブック・効かないアノテーションとレコード・書庫の木の決まりの破れ・読めない物・書庫を整える失敗・窓が見つけて知らせた warning（窓ごと）。
// 確かめるのはそれぞれの持ち主（annotations.go・records.go・tables.go・unreadable.go）で、ここは結果を持ってログに書き、一覧にする。
// warning は「その組み合わせ（プラグイン・ブック・UI マッピング）である間ずっと成り立つ問題」なので、今の一覧として持つ（一度きりの出来事は持たない）。
// 常駐のログには変わったときに書き、AI には MCP 公開ツールの actions が返す物の warnings として見せる

import (
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/internal/engine"
)

// SetWindowWarnings は窓 clientID が見つけた warning（{code, plugin, params} の並び）を、その窓の分として入れ替える。
// 文はエンジンが warning の表から作り（表に無い番号は捨てる）、前に無かった 1 行をログに書く。知らない窓なら false
func (h *Hub) SetWindowWarnings(clientID string, warnings json.RawMessage) (bool, error) {
	lines, err := h.engine.WarningLines(warnings)
	if err != nil {
		return false, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, ok := h.clients[clientID]; !ok {
		return false, nil
	}
	before := h.windowWarnings[clientID]
	for _, l := range lines {
		if !slices.Contains(before, l) {
			fmt.Fprintln(os.Stderr, "warning:", l)
		}
	}
	h.windowWarnings[clientID] = lines
	h.windowWarned[clientID] = windowWarnedOf(warnings)
	if !slices.Equal(before, lines) {
		h.tellDeveloperLogHeld()
	}
	return true, nil
}

// Warnings は今の warning の 1 行ずつ: 定義の warning、立つときに読めずに外した追加プラグイン、書庫の木の決まりが破れている warning、読めない物のフォルダの warning、書庫を整えるのに失敗している warning、warning のあるブック（ブックの並びの順）、
// 効かないアノテーション、窓が見つけた warning（同じ 1 行は 1 つ）
func (h *Hub) Warnings() []engine.Warning {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := slices.Clone(h.engine.Warnings())
	for _, d := range h.dropped {
		if d.line != (engine.Warning{}) {
			out = append(out, d.line)
		}
	}
	out = append(out, h.failedLines()...)
	out = append(out, h.clockStopLines()...)
	if h.libraryWarning != (engine.Warning{}) {
		out = append(out, h.libraryWarning)
	}
	// 読めない物のフォルダに移った物は、1 つずつの warning を出さず、件数の warning 1 つだけ。ゴミ箱の中のブックの warning は出さない（戻すと出る）
	if h.unreadableWarning != (engine.Warning{}) {
		out = append(out, h.unreadableWarning)
	}
	if h.settleWarning != (engine.Warning{}) {
		out = append(out, h.settleWarning)
	}
	for _, id := range h.order {
		if h.inUnreadable(id) || h.inTrash(id) {
			continue
		}
		if n, ok := h.bookWarnings[id]; ok {
			out = append(out, n.Warning)
		}
	}
	for _, id := range h.pagesNotInBooks() {
		if line, ok := h.pageWarnings[id]; ok {
			out = append(out, line)
		}
	}
	out = append(out, h.annotationWarningLines()...)
	out = append(out, h.recordWarningLines()...)
	ids := make([]string, 0, len(h.windowWarnings))
	for id := range h.windowWarnings {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	for _, id := range ids {
		for _, l := range h.windowWarnings[id] {
			if !slices.Contains(out, l) {
				out = append(out, l)
			}
		}
	}
	return out
}

// withWarnings は MCP 公開ツールの actions が返す物に、今の warning（warnings）を添える（無ければそのまま）
func withWarnings(catalog json.RawMessage, warnings []engine.Warning) json.RawMessage {
	if len(warnings) == 0 {
		return catalog
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(catalog, &fields) != nil {
		return catalog
	}
	lines := make([]string, len(warnings))
	for i, w := range warnings {
		lines[i] = w.String()
	}
	list, err := json.Marshal(lines)
	if err != nil {
		return catalog
	}
	fields["warnings"] = list
	out, err := json.Marshal(fields)
	if err != nil {
		return catalog
	}
	return out
}

// holdBookWarnings は、ブック ids を確かめた結果 found を一覧に持つ（変わった warning はログに書く。h.mu を持って呼ぶ）
func (h *Hub) holdBookWarnings(ids []string, found []engine.BookWarning) {
	before := map[engine.Warning]bool{}
	for _, id := range ids {
		if n, ok := h.bookWarnings[id]; ok {
			before[n.Warning] = true
		}
		delete(h.bookWarnings, id)
	}
	for _, n := range found {
		h.bookWarnings[n.Book] = n
		if !before[n.Warning] {
			fmt.Fprintln(os.Stderr, "warning:", n.Warning)
			before[n.Warning] = true
		}
	}
}

// unreadableBooks は、窓に渡す読めないブック（ブックごと読めない warning のあるブック。ゴミ箱の中も入れ、読めない物のフォルダの中は除く）の
// warning {code, plugin, params} の並び（id の順。窓はこれを読めないブックとし、判じずに書庫の表から外す。h.mu を持って呼ぶ）
func (h *Hub) unreadableBooks() []map[string]any {
	out := []map[string]any{}
	for _, id := range slices.Sorted(maps.Keys(h.bookWarnings)) {
		n := h.bookWarnings[id]
		if !n.Unreadable || h.inUnreadable(id) {
			continue
		}
		params := n.Params
		if params == nil {
			params = map[string]string{}
		}
		out = append(out, map[string]any{"code": n.Code, "plugin": "", "params": params})
	}
	return out
}

// OutsidePageWarnings は、warning のあるブックの外のページの id → その warning の 1 行
func (h *Hub) OutsidePageWarnings() map[string]engine.Warning {
	h.mu.Lock()
	defer h.mu.Unlock()
	return maps.Clone(h.pageWarnings)
}

// BookWarnings は warning のあるブックの id → そのブックの warning（読めない物のフォルダに移ったブックは入らない）
func (h *Hub) BookWarnings() map[string]engine.BookWarning {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := maps.Clone(h.bookWarnings)
	maps.DeleteFunc(out, func(id string, _ engine.BookWarning) bool { return h.inUnreadable(id) })
	return out
}

// recordWarningLines は、効かないレコードの warning の 1 行ずつ（種類の id、レコードの id の順。h.mu を持って呼ぶ）
func (h *Hub) recordWarningLines() []engine.Warning {
	keys := slices.SortedFunc(maps.Keys(h.recordLines), func(a, b recordKey) int {
		if c := strings.Compare(a.subject, b.subject); c != 0 {
			return c
		}
		return strings.Compare(a.id, b.id)
	})
	out := []engine.Warning{}
	for _, k := range keys {
		out = append(out, h.recordLines[k]...)
	}
	return append(append(out, h.versionLines...), h.copyLines...)
}

// holdSettleFailure は、書庫を整えるのに訳 reason（"engine"・"broken"・"write"。err はその誤り、無ければ nil）で失敗した事の warning（W033）を持つ。
// 変わったときは、常駐のログに warning と誤りを書く（h.mu を持って呼ぶか、起動の途中で呼ぶ）
func (h *Hub) holdSettleFailure(reason string, err error) {
	line, lineErr := h.engine.SettleFailed(reason)
	if lineErr != nil {
		// 文の表はエンジンの中だけに在るので、引けなければ番号と訳の鍵だけを持つ
		fmt.Fprintln(os.Stderr, "engine: could not make the warning W033:", lineErr)
		line = engine.Warning{Code: "W033", Text: reason}
	}
	if holdLine(&h.settleWarning, line) && err != nil {
		fmt.Fprintln(os.Stderr, "  ", err)
	}
}

// holdLine は、warning の 1 行 line（無ければ空）を held に持ち、空でなく前と変わったときは常駐のログに書く（書いたなら true。held を持つ物の鍵は呼び手が持つ）
func holdLine(held *engine.Warning, line engine.Warning) bool {
	logged := line != (engine.Warning{}) && line != *held
	if logged {
		fmt.Fprintln(os.Stderr, "warning:", line)
	}
	*held = line
	return logged
}
