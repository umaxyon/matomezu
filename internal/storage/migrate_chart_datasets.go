package storage

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
)

const (
	chartItem    = "@matomezu/data:shape-data"
	datasetType  = "@matomezu/data:dataset"
	datasetsMark = "@matomezu/data:datasets"
)

// chartsToDatasets は、ページに置いたチャート（どの深さの子の形も、slide の形も）が持つ表 table を、データセットのページに移し、チャートの props.dataset でそれを指す。
// データセットのページは、データセットのフォルダ（システムフォルダ。無ければ、常駐が起動して足すのと同じ形で、書庫ホームの先頭のシステムフォルダの印の順の所に作る）の末尾に入れる。
// 名前はチャートのキャプション（空なら利用者の設定の言語で「データセット」。日本語でなければ Dataset）で、フォルダの中で重なれば「名前 2」から番号を付ける。
// レコードが持つページの写し（アンサー控え・変更提案）は pages の表に無いので移さない（No Data で描く）。変えたページとフォルダは版を 1 上げる
func chartsToDatasets(tx *sql.Tx) error {
	pages, err := pageBodies(tx)
	if err != nil {
		return err
	}
	ids := make([]string, 0, len(pages))
	for id, body := range pages {
		if bytes.Contains(body, []byte(`"`+chartItem+`"`)) {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	sort.Strings(ids)
	var lang string
	if err := tx.QueryRow(`SELECT COALESCE(json_extract(body, '$."@matomezu/base:lang"'), '') FROM settings ORDER BY user LIMIT 1`).Scan(&lang); err != nil && err != sql.ErrNoRows {
		return err
	}
	m := &chartMigration{tx: tx, pages: pages, untitled: "Dataset", stamp: now()}
	if lang == "matomezu:ja" {
		m.untitled = "データセット"
	}
	for _, id := range ids {
		m.changed = false
		next, ok := m.editField(pages[id], "items")
		if ok {
			next, ok = m.editField(next, "slide")
		}
		if m.err != nil {
			return m.err
		}
		if !ok || !m.changed {
			continue
		}
		if _, err := tx.Exec(`UPDATE pages SET body = ?, version = version + 1, updated_at = ? WHERE id = ?`, string(next), m.stamp, id); err != nil {
			return err
		}
	}
	return m.writeFolder()
}

type chartMigration struct {
	tx       *sql.Tx
	pages    map[string]json.RawMessage
	untitled string
	stamp    string
	changed  bool
	err      error
	folder   string            // データセットのフォルダの id（まだ探していなければ空）
	body     json.RawMessage   // そのフォルダの行の本文
	lineup   []json.RawMessage // そのフォルダの並び（足した物を含む）
	titles   map[string]bool   // そのフォルダの直下の物の名前
	added    bool              // 並びに足したか
}

// editField は、オブジェクト obj のキー key の形の並びの、チャートの表を移した写し（キーが無ければそのまま）
func (m *chartMigration) editField(obj json.RawMessage, key string) (json.RawMessage, bool) {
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

// editShape は、形 shape（チャートで表を持てば移し、子の形 shapes も同じく移した写し）
func (m *chartMigration) editShape(shape json.RawMessage) (json.RawMessage, bool) {
	shape, ok := m.editField(shape, "shapes")
	if !ok || m.err != nil {
		return shape, ok
	}
	var head struct {
		Item  string `json:"item"`
		Props struct {
			Caption string `json:"caption"`
		} `json:"props"`
	}
	if json.Unmarshal(shape, &head) != nil || head.Item != chartItem {
		return shape, true
	}
	table, has := objectField(shape, "table")
	if !has {
		return shape, true
	}
	pairs, _ := objectPairs(shape)
	kept := pairs[:0]
	for _, p := range pairs {
		if p.key != "table" {
			kept = append(kept, p)
		}
	}
	next := joinPairs(kept)
	page, err := m.dataset(head.Props.Caption, table)
	if err != nil {
		m.err = err
		return shape, false
	}
	props := json.RawMessage(`{}`)
	if raw, ok := objectField(next, "props"); ok {
		props = raw
	}
	props, ok = withField(props, "dataset", marshal(page))
	if !ok {
		return shape, false
	}
	if next, ok = withField(next, "props", props); !ok {
		return shape, false
	}
	m.changed = true
	return next, true
}

// dataset は、表 table を持つデータセットのページを、名前 caption（空なら既定の名前）でデータセットのフォルダの末尾に作り、その id を返す
func (m *chartMigration) dataset(caption string, table json.RawMessage) (string, error) {
	if err := m.openFolder(); err != nil {
		return "", err
	}
	title := caption
	if title == "" {
		title = m.untitled
	}
	title = m.freeTitle(title)
	id := newUUID()
	page := marshal(map[string]any{"kind": "page", "id": id, "type": datasetType, "title": title,
		"paper": "@matomezu/base:a4", "orientation": "portrait", "table": table})
	if _, err := m.tx.Exec(`INSERT INTO pages (id, body, version, updated_at) VALUES (?, ?, 1, ?)`, id, string(page), m.stamp); err != nil {
		return "", err
	}
	if _, err := m.tx.Exec(`INSERT INTO entries (id, folder) VALUES (?, ?)`, id, m.folder); err != nil {
		return "", err
	}
	m.pages[id] = page
	m.titles[title] = true
	m.lineup = append(m.lineup, refOf("page", id))
	m.added = true
	return id, nil
}

// freeTitle は、データセットのフォルダの中で重ならない名前（重なれば「名前 2」から）
func (m *chartMigration) freeTitle(title string) string {
	if !m.titles[title] {
		return title
	}
	for n := 2; ; n++ {
		if t := title + " " + strconv.Itoa(n); !m.titles[t] {
			return t
		}
	}
}

// openFolder は、データセットのフォルダを探し（書庫ホームの直下）、無ければ作って書庫ホームの並びに入れる
func (m *chartMigration) openFolder() error {
	if m.folder != "" {
		return nil
	}
	folders, err := folderBodies(m.tx)
	if err != nil {
		return err
	}
	home, ok := lineupOf(folders[HomeID])
	if !ok {
		return fmt.Errorf("the library home cannot be read")
	}
	// 書庫ホームの先頭に印の順に並ぶシステムフォルダの中で、データセットのフォルダの印より後ろの最初の物の位置（無ければ、システムフォルダの後ろ）に入れる
	at, pinned := -1, 0
	for i, ref := range home {
		var e lineupRef
		mark := ""
		if json.Unmarshal(ref, &e) == nil && e.Kind == "folder" {
			mark = systemFolderMark(folders[e.ID])
		}
		if mark == "" {
			break
		}
		pinned = i + 1
		if mark == datasetsMark {
			m.folder, m.body = e.ID, folders[e.ID]
			m.lineup, _ = lineupOf(m.body)
			m.titles = map[string]bool{}
			for _, r := range m.lineup {
				var x lineupRef
				if json.Unmarshal(r, &x) == nil {
					m.titles[titleOf(m.pages[x.ID], folders[x.ID])] = true
				}
			}
			return nil
		}
		if at < 0 && mark > datasetsMark {
			at = i
		}
	}
	if at < 0 {
		at = pinned
	}
	id := newUUID()
	m.folder, m.lineup, m.titles, m.added = id, []json.RawMessage{}, map[string]bool{}, true
	m.body = marshal(map[string]any{"folderRole": "folder", "id": id, "systemFolder": datasetsMark, "lineup": []any{}})
	if _, err := m.tx.Exec(`INSERT INTO folders (id, body, version, updated_at) VALUES (?, ?, 1, ?)`, id, string(m.body), m.stamp); err != nil {
		return err
	}
	if _, err := m.tx.Exec(`INSERT INTO entries (id, folder) VALUES (?, ?)`, id, HomeID); err != nil {
		return err
	}
	next := make([]json.RawMessage, 0, len(home)+1)
	next = append(append(append(next, home[:at]...), refOf("folder", id)), home[at:]...)
	body, ok := withField(folders[HomeID], "lineup", marshal(next))
	if !ok {
		return fmt.Errorf("the library home could not be rewritten")
	}
	_, err = m.tx.Exec(`UPDATE folders SET body = ?, version = version + 1, updated_at = ? WHERE id = ?`, string(body), m.stamp, HomeID)
	return err
}

// writeFolder は、足したページをデータセットのフォルダの並びに書く
func (m *chartMigration) writeFolder() error {
	if !m.added {
		return nil
	}
	body, ok := withField(m.body, "lineup", marshal(m.lineup))
	if !ok {
		return fmt.Errorf("the datasets folder %s could not be rewritten", m.folder)
	}
	_, err := m.tx.Exec(`UPDATE folders SET body = ?, version = version + 1, updated_at = ? WHERE id = ?`, string(body), m.stamp, m.folder)
	return err
}

// systemFolderMark は、フォルダの行の本文のシステムフォルダの印（システムフォルダでなければ空）
func systemFolderMark(body json.RawMessage) string {
	var f struct {
		SystemFolder string `json:"systemFolder"`
	}
	_ = json.Unmarshal(body, &f)
	return f.SystemFolder
}

// titleOf は、ページの本文 page かフォルダの行の本文 folder の名前
func titleOf(page, folder json.RawMessage) string {
	var e struct {
		Title string `json:"title"`
	}
	if page != nil {
		_ = json.Unmarshal(page, &e)
	} else {
		_ = json.Unmarshal(folder, &e)
	}
	return e.Title
}
