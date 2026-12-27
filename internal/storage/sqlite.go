package storage

import (
	"database/sql"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/privatefile"
	_ "modernc.org/sqlite" // C を使わない SQLite（OS ごとの実行ファイルを 1 台から作れる）
)

type sqlStorage struct {
	db     *conn
	search *conn           // 探す文字の索引のある データベース（SQLite なら db と同じ。PostgreSQL なら手元の SQLite）
	kinds  map[string]kind // 種類の id → その種類の表（kinds.go）
	// defVersions は、種類の id → 今の対象の定義の版（SetKinds で伝えられた物。kinds.go）
	defVersions map[string]int
	pg          *pgParts // PostgreSQL のデータベースだけが持つ物（SQLite なら nil）
}

// OpenSQLite は path の SQLite を開き（無ければ作り）、表の形を最新にする
func OpenSQLite(path string) (Storage, error) { return OpenSQLiteWith(path, OpenOptions{}) }

// OpenOptions は、常駐が開くときだけ行う事
type OpenOptions struct {
	// BackupsDir は、表の形を移し替える前に、今のデータベースの写しを置くフォルダ（空なら写さない）
	BackupsDir string
	// Tidy は、開いたあとに、探す文字の索引をまとめ直し、空いた所を詰め、WAL を本体に書き戻すか
	Tidy bool
}

// OpenSQLiteWith は OpenSQLite に、常駐が開くときだけ行う事 o を足した物
func OpenSQLiteWith(path string, o OpenOptions) (Storage, error) {
	s, err := openSQLiteAt(path, DataVersion(), o.BackupsDir)
	if err != nil {
		return nil, err
	}
	if o.Tidy {
		if err := tidy(s.db.DB); err != nil {
			s.Close()
			return nil, err
		}
	}
	if path != ":memory:" {
		s.db.mark = newBackupMark(fileMark{path: path + markFileSuffix})
	}
	return s, nil
}

// openSQLiteAt は path の SQLite を開き（無ければ作り）、表の形を形 form まで移し替える（backups は migrateTo と同じ）
func openSQLiteAt(path string, form int, backups string) (*sqlStorage, error) {
	if path != ":memory:" {
		makeDataPrivate(path)
	}
	// 道筋はそのまま渡す（file: の URI にすると、Windows の \ の道筋の読み方が変わる）
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // 書くのは常駐 1 つ。つなぎを 1 本にして、書く順を 1 列にする
	db.SetConnMaxIdleTime(0)
	for _, p := range []string{`PRAGMA busy_timeout = 5000`, `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`} {
		if _, err := db.Exec(p); err != nil {
			db.Close()
			return nil, err
		}
	}
	if err := migrateTo(db, backups, form); err != nil {
		db.Close()
		return nil, err
	}
	c := &conn{DB: db}
	s := &sqlStorage{db: c, search: c}
	if err := s.loadKinds(); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

// tidy は、探す文字の索引の細切れをまとめ直し（書き足すたびに細切れが溜まり、データベースの半分ほどを占める）、空いた所を詰め、WAL を本体に書き戻す
func tidy(db *sql.DB) error {
	for _, q := range []string{`INSERT INTO search_fts(search_fts) VALUES('optimize')`, `VACUUM`, `PRAGMA wal_checkpoint(TRUNCATE)`} {
		if _, err := db.Exec(q); err != nil {
			return fmt.Errorf("tidy the data (%s): %w", q, err)
		}
	}
	return nil
}

// Stamp は時刻を、桁の決まった RFC 3339 の UTC にする（ミリ秒まで。文字のまま比べても新しい順になり、画面の toISOString と同じ形）
func Stamp(t time.Time) string { return t.UTC().Format("2006-01-02T15:04:05.000Z") }

func now() string { return Stamp(time.Now()) }

func (s *sqlStorage) Touched() (map[string]string, error) {
	// ブックごとの、フォルダを書いた時刻・その中のページとバインダを書いた時刻・バインダの中のページを書いた時刻・開いた時刻の、いちばん新しい物。
	// 返すのはブック（library.go）と、開いた時刻だけが残る物（フォルダの行もエントリも無い id）。バインダは、入っているブックの時刻に数えるので、それ自身は返さない。
	// 書庫ホームとフォルダは返さない（ブックの時刻は、入っているフォルダに数えない）
	notBook, err := s.notBookFolders()
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(`SELECT id, MAX(t) FROM (
		SELECT id, updated_at AS t FROM folders
		UNION ALL SELECT e.folder, p.updated_at FROM pages p JOIN entries e ON e.id = p.id
		UNION ALL SELECT e.folder, f.updated_at FROM folders f JOIN entries e ON e.id = f.id
		UNION ALL SELECT up.folder, p.updated_at FROM pages p JOIN entries e ON e.id = p.id JOIN entries up ON up.id = e.folder
		UNION ALL SELECT id, at FROM opened) AS w
		WHERE id IN (SELECT id FROM folders) OR id NOT IN (SELECT id FROM entries) GROUP BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var id, at string
		if err := rows.Scan(&id, &at); err != nil {
			return nil, err
		}
		if !notBook[id] {
			out[id] = at
		}
	}
	return out, rows.Err()
}

// notBookFolders は、ブックでないフォルダの行の id（一番上のフォルダ・フォルダ・バインダ。本文が読めない行はブックに数える）
func (s *sqlStorage) notBookFolders() (map[string]bool, error) {
	rows, err := s.db.Query(`SELECT id, body FROM folders`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id, body string
		if err := rows.Scan(&id, &body); err != nil {
			return nil, err
		}
		if role := RoleOf(json.RawMessage(body)); role != "" && !IsBookRole(role) {
			out[id] = true
		}
	}
	return out, rows.Err()
}

func (s *sqlStorage) Open(id, at string) error {
	_, err := s.db.Exec(`INSERT INTO opened (id, at) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at`, id, at)
	return err
}

func (s *sqlStorage) Pages() ([]Page, error) {
	rows, err := s.db.Query(`SELECT id, body, version FROM pages ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	pages := []Page{}
	for rows.Next() {
		var p Page
		var body string
		if err := rows.Scan(&p.ID, &body, &p.Version); err != nil {
			return nil, err
		}
		p.Body = json.RawMessage(body)
		pages = append(pages, p)
	}
	return pages, rows.Err()
}

func (s *sqlStorage) Folders() ([]Folder, error) {
	rows, err := s.db.Query(`SELECT id, body, version FROM folders ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	folders := []Folder{}
	for rows.Next() {
		var f Folder
		var body string
		if err := rows.Scan(&f.ID, &body, &f.Version); err != nil {
			return nil, err
		}
		f.Body = json.RawMessage(body)
		folders = append(folders, f)
	}
	return folders, rows.Err()
}

func (s *sqlStorage) Entries() (map[string]string, error) {
	rows, err := s.db.Query(`SELECT id, folder FROM entries`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var id, folder string
		if err := rows.Scan(&id, &folder); err != nil {
			return nil, err
		}
		out[id] = folder
	}
	return out, rows.Err()
}

// apply は f を 1 つのトランザクションで行う（f が error を返したら巻き戻す）
func (s *sqlStorage) apply(f func(tx *txn) error) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := f(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *sqlStorage) Apply(b Batch) error {
	step := b.steps()
	err := s.apply(func(tx *txn) error {
		for _, w := range b.Pages {
			if err := txPutRow(tx, "pages", w); err != nil {
				return err
			}
			step()
		}
		for _, w := range b.Folders {
			if err := txPutRow(tx, "folders", w); err != nil {
				return err
			}
			step()
		}
		// 出て行く分（どこにも入らなくなった・入っているフォルダが替わる）を先に消してから、入れる（同じエントリを 2 つのフォルダに入れる書き込みは、主キーが断る）
		for _, e := range b.Entries {
			if _, err := tx.Exec(`DELETE FROM entries WHERE id = ?`, e.ID); err != nil {
				return err
			}
		}
		for _, e := range b.Entries {
			if e.Folder == "" {
				continue
			}
			if _, err := tx.Exec(`INSERT INTO entries (id, folder) VALUES (?, ?)`, e.ID, e.Folder); err != nil {
				return err
			}
		}
		for _, id := range b.RemovedBooks {
			if _, err := tx.Exec(`DELETE FROM opened WHERE id = ?`, id); err != nil {
				return err
			}
		}
		for _, u := range []struct {
			table string
			body  *UserBody
		}{{"settings", b.Settings}} {
			if u.body == nil {
				continue
			}
			if err := txPutUser(tx, u.table, u.body.User, u.body.Body); err != nil {
				return err
			}
		}
		for _, a := range b.Annotations {
			if err := txPutList(tx, "page_annotations", "page", a.Page, a.Body); err != nil {
				return err
			}
		}
		for _, a := range b.RecordAnnotations {
			if err := txPutRecordList(tx, a); err != nil {
				return err
			}
		}
		for _, a := range b.BookAnnotations {
			if err := txPutList(tx, "book_annotations", "book", a.Page, a.Body); err != nil {
				return err
			}
		}
		if b.AIEditTickets != nil {
			if err := txPutTickets(tx, b.AIEditTickets); err != nil {
				return err
			}
		}
		for _, r := range b.Records {
			if err := s.txPutRecord(tx, r); err != nil {
				return err
			}
			step()
		}
		if s.search == s.db {
			for _, t := range b.SearchTexts {
				if err := txPutSearchText(tx, t); err != nil {
					return err
				}
				step()
			}
		}
		for _, c := range b.Counters {
			if _, err := tx.Exec(`INSERT INTO counters (subject, scope, next) VALUES (?, ?, ?)
				ON CONFLICT(subject, scope) DO UPDATE SET next = excluded.next`, c.Subject, c.Scope, c.Next); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil || s.search == s.db || len(b.SearchTexts) == 0 {
		return err
	}
	// 索引が別のデータベースにあるとき: 書けたあとに索引を書く。本体はもう書けているので、索引を書けなくても失敗にしない
	// （失敗と答えると、呼んだ側は何も書けていないと見て、置き場所とメモリがずれる）。残ったずれは、常駐の起動のときの SyncSearch が直す
	if err := s.putSearchTexts(b.SearchTexts, step); err != nil {
		fmt.Fprintln(os.Stderr, "storage: could not write the search index, which the next start puts right:", err)
	}
	return nil
}

// putSearchTexts は、本体と別のデータベースにある索引に texts を書く
func (s *sqlStorage) putSearchTexts(texts []SearchText, step func()) error {
	tx, err := s.search.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, t := range texts {
		if err := txPutSearchText(tx, t); err != nil {
			return err
		}
		step()
	}
	return tx.Commit()
}

// txPutRecord は、レコード 1 件を書く（置いてある版が Base のときだけ。作るときは Base 0 で、まだ無いときだけ。消すときも版を確かめる）。
// 種類の表があればそこに、索引キーの値と一緒に書く。無ければ、中を解釈しない表 records に書く
func (s *sqlStorage) txPutRecord(tx *txn, w RecordWrite) error {
	k, known := s.kinds[w.Subject]
	table, match, args := "records", "subject = ? AND id = ?", []any{w.Subject, w.ID}
	if known {
		table, match, args = k.table, "id = ?", []any{w.ID}
	}
	var version int64
	err := tx.QueryRow(`SELECT version FROM `+table+` WHERE `+match, args...).Scan(&version)
	have := !errors.Is(err, sql.ErrNoRows)
	if err != nil && have {
		return err
	}
	if (have && version != w.Base) || (!have && w.Base != 0) {
		return ErrConflict
	}
	cols, marks, sets := "", "", ""
	var keys []any
	if known {
		keys = keyArgs(k, w.Keys)
		for i := range k.keys {
			cols += fmt.Sprintf(", k%d", i)
			marks += ", ?"
			sets += fmt.Sprintf(", k%d = ?", i)
		}
	}
	switch {
	case w.Removed:
		_, err = tx.Exec(`DELETE FROM `+table+` WHERE `+match, args...)
	case !have && known:
		_, err = tx.Exec(`INSERT INTO `+table+` (id, body, version, def_version, updated_at`+cols+`) VALUES (?, ?, 1, ?, ?`+marks+`)`, append([]any{w.ID, string(w.Body), k.version, now()}, keys...)...)
	case !have:
		_, err = tx.Exec(`INSERT INTO records (subject, id, body, version, def_version, updated_at) VALUES (?, ?, ?, 1, 1, ?)`, w.Subject, w.ID, string(w.Body), now())
	case known:
		// 書いた行には今の定義の版を記す（今の版と違う行は読む人に見えないので、書けるのは版を移し替えた物だけ）
		_, err = tx.Exec(`UPDATE `+table+` SET body = ?, version = ?, def_version = ?, updated_at = ?`+sets+` WHERE `+match, append(append([]any{string(w.Body), w.Base + 1, k.version, now()}, keys...), args...)...)
	default:
		_, err = tx.Exec(`UPDATE `+table+` SET body = ?, version = ?, updated_at = ? WHERE `+match, append([]any{string(w.Body), w.Base + 1, now()}, args...)...)
	}
	return err
}

func (s *sqlStorage) Records() ([]Record, error) {
	query := `SELECT subject, id, body, version FROM records`
	var args []any
	for subject, k := range s.kinds {
		query += ` UNION ALL SELECT ?, id, body, version FROM ` + k.table + ` WHERE def_version = ?`
		args = append(args, subject, k.version)
	}
	rows, err := s.db.Query(query+` ORDER BY 1, 2`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Record{}
	for rows.Next() {
		var r Record
		var body string
		if err := rows.Scan(&r.Subject, &r.ID, &body, &r.Version); err != nil {
			return nil, err
		}
		r.Body = json.RawMessage(body)
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *sqlStorage) OtherVersions() ([]Record, error) {
	out := []Record{}
	for subject, k := range s.kinds {
		rows, err := s.db.Query(`SELECT id, body, version, def_version FROM `+k.table+` WHERE def_version <> ? ORDER BY id`, k.version)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			r := Record{Subject: subject}
			var body string
			if err := rows.Scan(&r.ID, &body, &r.Version, &r.DefVersion); err != nil {
				rows.Close()
				return nil, err
			}
			r.Body = json.RawMessage(body)
			out = append(out, r)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, err
		}
	}
	slices.SortFunc(out, func(a, b Record) int { return strings.Compare(a.Subject+"\x00"+a.ID, b.Subject+"\x00"+b.ID) })
	return out, nil
}

func (s *sqlStorage) GoneVersions(ids []string) (map[string]int64, error) {
	out := map[string]int64{}
	for _, id := range ids {
		var v int64
		err := s.db.QueryRow(`SELECT version FROM gone_versions WHERE id = ?`, id).Scan(&v)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		if err != nil {
			return nil, err
		}
		out[id] = v
	}
	return out, nil
}

func (s *sqlStorage) Counters() ([]Counter, error) {
	rows, err := s.db.Query(`SELECT subject, scope, next FROM counters ORDER BY subject, scope`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Counter{}
	for rows.Next() {
		var c Counter
		if err := rows.Scan(&c.Subject, &c.Scope, &c.Next); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// txPutRow は、ページかフォルダの表 table の 1 行を書く（置いてある版が Base のときだけ。作るときは Base 0 で、まだ無いときだけ。消すときも版を確かめる）。
// 版が違えば ErrConflict
func txPutRow(tx *txn, table string, w RowWrite) error {
	var version int64
	err := tx.QueryRow(`SELECT version FROM `+table+` WHERE id = ?`, w.ID).Scan(&version)
	have := !errors.Is(err, sql.ErrNoRows)
	if err != nil && have {
		return err
	}
	if (have && version != w.Base) || (!have && w.Base != 0) {
		return ErrConflict
	}
	switch {
	case w.Removed:
		// 消した行の最後の版を覚える（同じ id で入れ直したら、その続きから振る）
		if _, err = tx.Exec(`DELETE FROM `+table+` WHERE id = ?`, w.ID); err == nil {
			_, err = tx.Exec(`INSERT INTO gone_versions (id, version) VALUES (?, ?)
				ON CONFLICT(id) DO UPDATE SET version = excluded.version`, w.ID, version)
		}
	case !have:
		var gone int64
		if err = tx.QueryRow(`SELECT version FROM gone_versions WHERE id = ?`, w.ID).Scan(&gone); err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if _, err = tx.Exec(`INSERT INTO `+table+` (id, body, version, updated_at) VALUES (?, ?, ?, ?)`, w.ID, string(w.Body), gone+1, now()); err == nil {
			_, err = tx.Exec(`DELETE FROM gone_versions WHERE id = ?`, w.ID)
		}
	default:
		_, err = tx.Exec(`UPDATE `+table+` SET body = ?, version = ?, updated_at = ? WHERE id = ?`, string(w.Body), w.Base+1, now(), w.ID)
	}
	return err
}

// txPutUser は、利用者ごとの表 table（settings・participant_notes・departures）の user の行を置き換える
func txPutUser(tx *txn, table, user string, body json.RawMessage) error {
	_, err := tx.Exec(`INSERT INTO `+table+` ("user", body, updated_at) VALUES (?, ?, ?)
		ON CONFLICT("user") DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`, user, string(body), now())
	return err
}

// txPutList は、並びを 1 行に持つ表 table（page_annotations・book_annotations）の、鍵の列 column が key の行を置き換える（空の並びなら消す）
func txPutList(tx *txn, table, column, key string, body json.RawMessage) error {
	if empty(body) {
		_, err := tx.Exec(`DELETE FROM `+table+` WHERE `+column+` = ?`, key)
		return err
	}
	_, err := tx.Exec(`INSERT INTO `+table+` (`+column+`, body, updated_at) VALUES (?, ?, ?)
		ON CONFLICT(`+column+`) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`, key, string(body), now())
	return err
}

func (s *sqlStorage) Annotations() (map[string]json.RawMessage, error) {
	return s.lists(`SELECT page, body FROM page_annotations`)
}

func (s *sqlStorage) BookAnnotations() (map[string]json.RawMessage, error) {
	return s.lists(`SELECT book, body FROM book_annotations`)
}

// lists は、並びを 1 行に持つ表を引く query（鍵と並びの 2 列）の、鍵ごとの並び
func (s *sqlStorage) lists(query string) (map[string]json.RawMessage, error) {
	rows, err := s.db.Query(query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	all := map[string]json.RawMessage{}
	for rows.Next() {
		var page, body string
		if err := rows.Scan(&page, &body); err != nil {
			return nil, err
		}
		all[page] = json.RawMessage(body)
	}
	return all, rows.Err()
}

// txPutRecordList は、表 record_annotations の、種類と id が a の行を置き換える（空の並びなら消す）
func txPutRecordList(tx *txn, a RecordBody) error {
	if empty(a.Body) {
		_, err := tx.Exec(`DELETE FROM record_annotations WHERE subject = ? AND id = ?`, a.Subject, a.Record)
		return err
	}
	_, err := tx.Exec(`INSERT INTO record_annotations (subject, id, body, updated_at) VALUES (?, ?, ?, ?)
		ON CONFLICT(subject, id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
		a.Subject, a.Record, string(a.Body), now())
	return err
}

func (s *sqlStorage) RecordAnnotations() (map[RecordKey]json.RawMessage, error) {
	rows, err := s.db.Query(`SELECT subject, id, body FROM record_annotations`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	all := map[RecordKey]json.RawMessage{}
	for rows.Next() {
		var subject, id, body string
		if err := rows.Scan(&subject, &id, &body); err != nil {
			return nil, err
		}
		all[RecordKey{subject, id}] = json.RawMessage(body)
	}
	return all, rows.Err()
}

// txPutTickets は、AI 編集チケットの並びの全部（表 ai_edit_tickets の 1 行）を置き換える（空の並びなら消す）
func txPutTickets(tx *txn, body json.RawMessage) error {
	if empty(body) {
		_, err := tx.Exec(`DELETE FROM ai_edit_tickets`)
		return err
	}
	_, err := tx.Exec(`INSERT INTO ai_edit_tickets (id, body, updated_at) VALUES (1, ?, ?)
		ON CONFLICT(id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`, string(body), now())
	return err
}

func (s *sqlStorage) AIEditTickets() (json.RawMessage, error) {
	var body string
	err := s.db.QueryRow(`SELECT body FROM ai_edit_tickets`).Scan(&body)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return json.RawMessage(body), nil
}

func (s *sqlStorage) PutAIEditTickets(body json.RawMessage) error {
	return s.Apply(Batch{AIEditTickets: body})
}

// empty は、並びの JSON が空（[] か null）か
func empty(body json.RawMessage) bool {
	var list []json.RawMessage
	return json.Unmarshal(body, &list) == nil && len(list) == 0
}

func (s *sqlStorage) Settings(user string) (json.RawMessage, error) {
	var body string
	err := s.db.QueryRow(`SELECT body FROM settings WHERE "user" = ?`, user).Scan(&body)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return json.RawMessage(body), nil
}

func (s *sqlStorage) ParticipantNotes(user string) (json.RawMessage, error) {
	var body string
	err := s.db.QueryRow(`SELECT body FROM participant_notes WHERE "user" = ?`, user).Scan(&body)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return json.RawMessage(body), nil
}

func (s *sqlStorage) PutParticipantNotes(user string, body json.RawMessage) error {
	return s.apply(func(tx *txn) error { return txPutUser(tx, "participant_notes", user, body) })
}

func (s *sqlStorage) Departures(user string) (json.RawMessage, error) {
	var body string
	err := s.db.QueryRow(`SELECT body FROM departures WHERE "user" = ?`, user).Scan(&body)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return json.RawMessage(body), nil
}

func (s *sqlStorage) PutDepartures(user string, body json.RawMessage) error {
	return s.apply(func(tx *txn) error { return txPutUser(tx, "departures", user, body) })
}

func (s *sqlStorage) ResidentRecord(user, name string) (json.RawMessage, error) {
	var body string
	err := s.db.QueryRow(`SELECT body FROM resident_records WHERE "user" = ? AND name = ?`, user, name).Scan(&body)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return json.RawMessage(body), nil
}

func (s *sqlStorage) PutResidentRecord(user, name string, body json.RawMessage) error {
	return s.apply(func(tx *txn) error {
		_, err := tx.Exec(`INSERT INTO resident_records ("user", name, body, updated_at) VALUES (?, ?, ?, ?)
			ON CONFLICT("user", name) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`, user, name, string(body), now())
		return err
	})
}

func (s *sqlStorage) Close() error {
	if s.pg != nil {
		s.closePG()
	}
	return s.db.Close()
}

func (s *sqlStorage) BackupTo(path string) error {
	if s.pg == nil {
		return vacuumInto(s.db.DB, path) // 書いた数にも、書いていない印にも数えない
	}
	// PostgreSQL のデータベースも、SQLite の 1 ファイルとして取る（一覧・リストアは SQLite と同じ）
	if err := privatefile.Create(path); err != nil {
		return err
	}
	dst, err := openSQLiteAt(path, DataVersion(), "")
	if err != nil {
		os.Remove(path)
		return err
	}
	// 写す間、置き場に付き物（-wal・-shm・-journal）を置かない
	var mode string
	err = dst.db.DB.QueryRow(`PRAGMA journal_mode = MEMORY`).Scan(&mode)
	if err == nil && mode != "memory" {
		err = fmt.Errorf("the backup keeps its journal in %s", mode)
	}
	if err != nil {
		dst.Close()
		os.Remove(path)
		return err
	}
	if err := Copy(dst, s); err != nil {
		dst.Close()
		os.Remove(path)
		return err
	}
	return dst.Close()
}

func (s *sqlStorage) Changes() (int64, error) {
	if s.db.pg {
		return s.db.writes.Load(), nil
	}
	var n int64
	err := s.db.QueryRow(`SELECT total_changes()`).Scan(&n)
	return n, err
}

// FormOf は、SQLite のファイル path のデータの形の番号（PRAGMA user_version）。ファイルの頭の 60〜63 バイト目を読むだけで、開かない（開くと WAL の付き物ができる）
func FormOf(path string) (int, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	head := make([]byte, 100)
	if _, err := io.ReadFull(f, head); err != nil {
		return 0, fmt.Errorf("%s is not a matomezu data file: %w", path, err)
	}
	if string(head[:16]) != "SQLite format 3\x00" {
		return 0, fmt.Errorf("%s is not a matomezu data file", path)
	}
	return int(binary.BigEndian.Uint32(head[60:64])), nil
}

// CopyData は、閉じている SQLite のファイル src（WAL の中の書き込みも）を、無いファイル dst へ写す。移し替えない
func CopyData(src, dst string) error {
	db, err := sql.Open("sqlite", src)
	if err != nil {
		return err
	}
	defer db.Close()
	return vacuumInto(db, dst)
}

// CopyDataTemp は、データのファイル src を tempDir の下の一時フォルダに写す。drop で消す。tempDir が空なら誤り
func CopyDataTemp(src, tempDir, prefix string) (copied string, drop func(), err error) {
	if tempDir == "" {
		return "", nil, errors.New("no folder for temp files")
	}
	dir, err := os.MkdirTemp(tempDir, prefix)
	if err != nil {
		return "", nil, err
	}
	drop = func() { os.RemoveAll(dir) }
	copied = filepath.Join(dir, "data.db")
	if err := CopyData(src, copied); err != nil {
		drop()
		return "", nil, err
	}
	return copied, drop, nil
}

// versionTables は、db の、版（version の列）を持つ表の名前
func versionTables(db *sql.DB) ([]string, error) {
	rows, err := db.Query(`SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name = 'version'`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		out = append(out, name)
	}
	return out, rows.Err()
}

// MaxVersion は、閉じている SQLite のファイル path の、ページ・バインダ・レコードなどの版の一番大きな番号
func MaxVersion(path string) (int64, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return 0, err
	}
	defer db.Close()
	tables, err := versionTables(db)
	if err != nil {
		return 0, err
	}
	var top int64
	for _, t := range tables {
		var v sql.NullInt64
		if err := db.QueryRow(`SELECT MAX(version) FROM "` + t + `"`).Scan(&v); err != nil {
			return 0, err
		}
		top = max(top, v.Int64)
	}
	return top, nil
}

// RaiseVersions は、閉じている SQLite のファイル path の、ページ・バインダ・レコードなどの版を、どれも by だけ進める。
// データを入れ替えたときに、前のデータで答えた版と同じ番号が、別の中身に付かないように（by に前のデータの MaxVersion を渡す）
func RaiseVersions(path string, by int64) error {
	if by <= 0 {
		return nil
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return err
	}
	defer db.Close()
	tables, err := versionTables(db)
	if err != nil {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, t := range tables {
		if _, err := tx.Exec(`UPDATE "`+t+`" SET version = version + ?`, by); err != nil {
			return err
		}
	}
	return tx.Commit()
}
