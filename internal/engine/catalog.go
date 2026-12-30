package engine

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"sort"
	"strings"
)

// AIIndexKey は、AI の一覧（web/src/engine/ai-catalog.ts の aiCatalog）の中の、目次の名前
const AIIndexKey = "index"

// AICatalogIndex は MCP 公開ツールの actions が、引数なしで返す物: 一覧の版 version と、目次 index（作るのは aiCatalog。どの表も id と題名と選ぶのに要る物だけ）。
// どの表がどの形かは知らず、JS の側が作った目次をそのまま返す
func (e *Engine) AICatalogIndex() json.RawMessage {
	e.mu.Lock()
	defer e.mu.Unlock()
	fields := e.aiFields()
	return marshalFields(map[string]json.RawMessage{"version": quote(e.aiVersion()), AIIndexKey: fields[AIIndexKey]})
}

// aiActionsTable は、AI の一覧の中の、アクションの表の名前（頭のプラグイン名を付け忘れた名前を、名前の終わりで探す表）
const aiActionsTable = "actions"

// AICatalogEntries は、MCP 公開ツールの actions が ids を受けたとき返す物: 一覧の表ごとに、id が ids にある物の全文（表の名前 → 並び）と、どの表にも無い id（unknown）。
// 表が違えば同じ id があり得るので、表ごとに分けて返す。
// どの表にも無い id がアクションの名前の終わりと一致するとき（actionsLike の決まり。プラグインの部分を間違えた id も）は、1 つに決まるなら全文を返して正しい名前を添え（corrected: 渡した名前 → 正しい名前）、
// 2 つ以上なら選ばず候補の正しい名前だけを返す（ambiguous: 渡した名前 → 正しい名前の並び）
func (e *Engine) AICatalogEntries(ids []string) json.RawMessage {
	e.mu.Lock()
	defer e.mu.Unlock()
	want := map[string]bool{}
	for _, id := range ids {
		want[id] = true
	}
	found := map[string]bool{}
	out := map[string]json.RawMessage{"version": quote(e.aiVersion())}
	tables := map[string][]json.RawMessage{}
	for table, raw := range e.aiFields() {
		var list []json.RawMessage
		if table == AIIndexKey || json.Unmarshal(raw, &list) != nil {
			continue
		}
		tables[table] = list
		picked := []json.RawMessage{}
		for _, entry := range list {
			if id := entryID(entry); want[id] {
				picked = append(picked, entry)
				found[id] = true
			}
		}
		if len(picked) > 0 {
			out[table], _ = json.Marshal(picked)
		}
	}
	unknown := []string{}
	corrected := map[string]string{}
	ambiguous := map[string][]string{}
	var fixed []json.RawMessage
	for id := range want {
		if found[id] {
			continue
		}
		hits, names := actionsLike(tables[aiActionsTable], id)
		switch len(hits) {
		case 0:
			unknown = append(unknown, id)
		case 1:
			corrected[id] = names[0]
			// 同じアクションの全文は 1 度だけ（ids で名指したか、ほかの id がもう正したなら足さない）
			if !found[names[0]] {
				found[names[0]] = true
				fixed = append(fixed, hits[0])
			}
		default:
			ambiguous[id] = names
		}
	}
	if len(fixed) > 0 {
		var already []json.RawMessage
		_ = json.Unmarshal(out[aiActionsTable], &already)
		out[aiActionsTable], _ = json.Marshal(append(already, fixed...))
	}
	if len(corrected) > 0 {
		out["corrected"], _ = json.Marshal(corrected)
	}
	if len(ambiguous) > 0 {
		out["ambiguous"], _ = json.Marshal(ambiguous)
	}
	sort.Strings(unknown)
	if len(unknown) > 0 {
		out["unknown"], _ = json.Marshal(unknown)
	}
	return marshalFields(out)
}

// actionsEnding は、AI に見せるアクションの表 list のうち、id が name で終わる物と、その id の並び（名前の順）
func actionsEnding(list []json.RawMessage, name string) (hits []json.RawMessage, names []string) {
	type hit struct {
		entry json.RawMessage
		id    string
	}
	var found []hit
	for _, entry := range list {
		if full := entryID(entry); endsWithName(full, name) {
			found = append(found, hit{entry, full})
		}
	}
	sort.Slice(found, func(i, j int) bool { return found[i].id < found[j].id })
	for _, f := range found {
		hits, names = append(hits, f.entry), append(names, f.id)
	}
	return hits, names
}

// ActionsLike は、perform が無いと断ったアクション id に近い、AI に見せるアクションの id の並び（名前の順。actionsLike の決まり）
func (e *Engine) ActionsLike(id string) []string {
	e.mu.Lock()
	defer e.mu.Unlock()
	var list []json.RawMessage
	_ = json.Unmarshal(e.aiFields()[aiActionsTable], &list)
	_, names := actionsLike(list, id)
	return names
}

// actionsLike は、アクションの表 list のうち、id に近い物と、その id の並び（名前の順）: id で終わる物。
// 無ければ、id の名前の部分（最後の : より後。プラグインの部分を間違えた id のため）で終わる物。actions の ids と perform の断りで同じ決まりを使う
func actionsLike(list []json.RawMessage, id string) ([]json.RawMessage, []string) {
	hits, names := actionsEnding(list, id)
	if i := strings.LastIndex(id, ":"); len(hits) == 0 && i >= 0 {
		return actionsEnding(list, id[i+1:])
	}
	return hits, names
}

// endsWithName は、full（@プラグイン:名前 の形）が、頭を省いた name で終わるか。区切りは : か /（名前の途中で切らない）
func endsWithName(full, name string) bool {
	if name == "" || !strings.HasSuffix(full, name) || len(full) == len(name) {
		return false
	}
	c := full[len(full)-len(name)-1]
	return c == ':' || c == '/'
}

// aiVersion は一覧の版: 一覧の中身から作る印（追加プラグインを足し引きすると変わる。e.mu を持って呼ぶ）
func (e *Engine) aiVersion() string {
	sum := sha256.Sum256(e.aiCatalog)
	return hex.EncodeToString(sum[:])[:12]
}

// aiFields は一覧の最上位の項目（e.mu を持って呼ぶ）
func (e *Engine) aiFields() map[string]json.RawMessage {
	fields := map[string]json.RawMessage{}
	_ = json.Unmarshal(e.aiCatalog, &fields)
	return fields
}

// entryID は表の 1 つの物の id（オブジェクトなら id の項目、文字列ならその文字列）
func entryID(entry json.RawMessage) string {
	var s string
	if json.Unmarshal(entry, &s) == nil {
		return s
	}
	var o struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(entry, &o)
	return o.ID
}

func quote(s string) json.RawMessage {
	out, _ := json.Marshal(s)
	return out
}

func marshalFields(fields map[string]json.RawMessage) json.RawMessage {
	out, _ := json.Marshal(fields)
	return out
}
