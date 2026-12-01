package storage

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"strings"
)

// 文字をブロックの並び（blocks）で持つようにした箱のアイテム
var boxItems = map[string]bool{"@matomezu/box:shape-box": true, "@matomezu/box:shape-nest-box": true}

// やめた箱の文字の項目
var droppedBoxProps = map[string]bool{"caption": true, "rule": true, "body": true, "captionAlign": true, "bodyAlign": true, "bodyWidth": true}

// boxesToBlocks は、ページに置いた箱（どの深さの子の形も）の文字の項目を、ブロックの並び blocks に移す。
// キャプションは太字のブロック（寄せは captionAlign、無ければ中央）、本文はその下のブロック（寄せは bodyAlign、幅は bodyWidth）。空白だけの物は作らない。
// 本文だけで子も縦の位置も無い箱は、縦の位置を上（top）にする（ブロックが 1 つの箱は真ん中に置くので、今の見た目を保つ）。
// ブロックの id は、そのページのどの id とも重ならない短い id。大きさと子の位置は変えない（文字の幅は画面の側でしか測れない）。
// ほかのキーの順と値は変えず、変えた行の版を 1 上げる。レコード（変更提案郵便に乗った item-update など）は見ない
func boxesToBlocks(tx *sql.Tx) error {
	pages, err := pageBodies(tx)
	if err != nil {
		return err
	}
	for id, body := range pages {
		if !bytes.Contains(body, []byte(`"@matomezu/box:shape-`)) {
			continue
		}
		next, changed := pageWithBlocks(body)
		if !changed {
			continue
		}
		if _, err := tx.Exec(`UPDATE pages SET body = ?, version = version + 1 WHERE id = ?`, string(next), id); err != nil {
			return err
		}
	}
	return nil
}

// pageWithBlocks は、ページの本文 body の箱を移した本文（変えなければ changed が false）
func pageWithBlocks(body json.RawMessage) (json.RawMessage, bool) {
	var all any
	if json.Unmarshal(body, &all) != nil {
		return body, false
	}
	taken := map[string]bool{}
	idsInto(all, taken)
	m := &boxMigration{taken: taken}
	next, ok := m.editField(body, "items")
	return next, ok && m.changed
}

type boxMigration struct {
	taken   map[string]bool
	changed bool
}

// editField は、オブジェクト obj のキー key の形の並びの、箱を移した写し
func (m *boxMigration) editField(obj json.RawMessage, key string) (json.RawMessage, bool) {
	pairs, ok := objectPairs(obj)
	if !ok {
		return obj, false
	}
	for i, p := range pairs {
		if p.key != key {
			continue
		}
		var shapes []json.RawMessage
		if json.Unmarshal(p.value, &shapes) != nil {
			return obj, false
		}
		for j, s := range shapes {
			next, ok := m.editShape(s)
			if !ok {
				return obj, false
			}
			shapes[j] = next
		}
		pairs[i].value = joinArray(shapes)
	}
	return joinPairs(pairs), true
}

// editShape は、形 shape（箱なら文字を移し、子の形 shapes も同じく移した写し）
func (m *boxMigration) editShape(shape json.RawMessage) (json.RawMessage, bool) {
	shape, ok := m.editField(shape, "shapes")
	if !ok {
		return shape, false
	}
	var head struct {
		Item   string                     `json:"item"`
		Props  map[string]json.RawMessage `json:"props"`
		Blocks json.RawMessage            `json:"blocks"`
		Shapes []json.RawMessage          `json:"shapes"`
	}
	if json.Unmarshal(shape, &head) != nil || !boxItems[head.Item] || head.Blocks != nil {
		return shape, true
	}
	var caption, body, captionAlign, bodyAlign string
	var bodyWidth json.RawMessage
	_ = json.Unmarshal(head.Props["caption"], &caption)
	_ = json.Unmarshal(head.Props["body"], &body)
	_ = json.Unmarshal(head.Props["captionAlign"], &captionAlign)
	_ = json.Unmarshal(head.Props["bodyAlign"], &bodyAlign)
	bodyWidth = head.Props["bodyWidth"]
	blocks := []json.RawMessage{}
	if strings.TrimSpace(caption) != "" {
		blocks = append(blocks, m.block(boldLines(caption), orDefault(captionAlign, "center"), nil))
	}
	if strings.TrimSpace(body) != "" {
		blocks = append(blocks, m.block(body, orDefault(bodyAlign, "left"), bodyWidth))
	}
	props := json.RawMessage(`{}`)
	if raw, ok := objectField(shape, "props"); ok {
		props = raw
	}
	propPairs, ok := objectPairs(props)
	if !ok {
		return shape, false
	}
	kept := propPairs[:0]
	for _, p := range propPairs {
		if !droppedBoxProps[p.key] {
			kept = append(kept, p)
		}
	}
	_, hasVAlign := head.Props["vAlign"]
	if !hasVAlign && len(head.Shapes) == 0 && strings.TrimSpace(caption) == "" && strings.TrimSpace(body) != "" {
		kept = append(kept, pair{"vAlign", json.RawMessage(`"top"`)})
	}
	next, ok := withField(shape, "props", joinPairs(kept))
	if !ok {
		return shape, false
	}
	if len(blocks) > 0 {
		if next, ok = withField(next, "blocks", joinArray(blocks)); !ok {
			return shape, false
		}
	}
	m.changed = true
	return next, true
}

// block は、文字 text・寄せ align・幅 width（無ければ nil）のブロック（id はページで重ならない物を振る）
func (m *boxMigration) block(text, align string, width json.RawMessage) json.RawMessage {
	id := ""
	for id == "" || m.taken[id] {
		id = strings.ReplaceAll(newUUID(), "-", "")[:10]
	}
	m.taken[id] = true
	pairs := []pair{{"id", jsonString(id)}, {"text", jsonString(text)}, {"align", jsonString(align)}}
	if width != nil {
		pairs = append(pairs, pair{"width", width})
	}
	return joinPairs(pairs)
}

func orDefault(s, fallback string) string {
	if s == "" {
		return fallback
	}
	return s
}

// boldLines は、装飾の無い文字 text の空でない行を、それぞれ太字の印でくくった本文。
// 印の字（* { } \）の前にはいつも \ を置く（base の rich.ts は、\ の後ろのその字を、場所に関わらずその字のまま読む）
func boldLines(text string) string {
	lines := strings.Split(text, "\n")
	for i, l := range lines {
		if l != "" {
			lines[i] = "**" + richEscaper.Replace(l) + "**"
		}
	}
	return strings.Join(lines, "\n")
}

var richEscaper = strings.NewReplacer(`\`, `\\`, `*`, `\*`, `{`, `\{`, `}`, `\}`)

// idsInto は、値 v の中のどの深さのオブジェクトの id も ids に入れる
func idsInto(v any, ids map[string]bool) {
	switch x := v.(type) {
	case map[string]any:
		if id, ok := x["id"].(string); ok {
			ids[id] = true
		}
		for _, c := range x {
			idsInto(c, ids)
		}
	case []any:
		for _, c := range x {
			idsInto(c, ids)
		}
	}
}

type pair struct {
	key   string
	value json.RawMessage
}

// objectPairs は、オブジェクト obj のキーと値を、書かれた順に
func objectPairs(obj json.RawMessage) ([]pair, bool) {
	dec := json.NewDecoder(bytes.NewReader(obj))
	if t, err := dec.Token(); err != nil || t != json.Delim('{') {
		return nil, false
	}
	var out []pair
	for dec.More() {
		t, err := dec.Token()
		k, isKey := t.(string)
		if err != nil || !isKey {
			return nil, false
		}
		var v json.RawMessage
		if dec.Decode(&v) != nil {
			return nil, false
		}
		out = append(out, pair{k, v})
	}
	return out, true
}

// objectField は、オブジェクト obj のキー key の値
func objectField(obj json.RawMessage, key string) (json.RawMessage, bool) {
	pairs, ok := objectPairs(obj)
	for _, p := range pairs {
		if p.key == key {
			return p.value, ok
		}
	}
	return nil, false
}

func joinPairs(pairs []pair) json.RawMessage {
	var out bytes.Buffer
	out.WriteByte('{')
	for i, p := range pairs {
		if i > 0 {
			out.WriteByte(',')
		}
		out.Write(jsonString(p.key))
		out.WriteByte(':')
		out.Write(p.value)
	}
	out.WriteByte('}')
	return out.Bytes()
}

func joinArray(items []json.RawMessage) json.RawMessage {
	var out bytes.Buffer
	out.WriteByte('[')
	for i, v := range items {
		if i > 0 {
			out.WriteByte(',')
		}
		out.Write(v)
	}
	out.WriteByte(']')
	return out.Bytes()
}
