package storage

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"sync"
	"sync/atomic"
)

// backupMark は、毎日の分・今すぐの分を取ったあとに書いていないことの印（中身はそのバックアップのファイル名）。
// 常駐が立つときに、前の分のあとに書かれたかを見る（WrittenSinceBackup）。時刻を比べないので、時計が飛んでも見落とさない。
// 書き始める前に印を消すので、書けたあとに落ちても印は残らない
type backupMark struct {
	mu sync.Mutex
	// maybe は、印が残っているかもしれないこと（開いた時は分からないので true）
	maybe bool
	// started・finished は、書き始めた数と書き終えた数（書けなかった物も数える）
	started, finished atomic.Int64
	keep              markKeeper
}

// markKeeper は、印の置き場（PostgreSQL はデータベースの matomezu_meta、SQLite はデータのファイルの横のファイル）。
// 印を読み書きしても、書いた数（Changes）に数えない
type markKeeper interface {
	read() (string, error) // 印が無ければ ""
	leave(name string) error
	remove() error
}

// markPoint は、バックアップを取り始めた時の、書き始めた数と書き終えた数
type markPoint struct{ started, finished int64 }

func newBackupMark(keep markKeeper) *backupMark { return &backupMark{maybe: true, keep: keep} }

// writing は、書き始める前に呼ぶ（印を消せなければ書かない）
func (m *backupMark) writing() error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.maybe {
		if err := m.keep.remove(); err != nil {
			return fmt.Errorf("remove the mark of the last backup: %w", err)
		}
		m.maybe = false
	}
	m.started.Add(1)
	return nil
}

// written は、書き終えたら（書けなくても）呼ぶ
func (m *backupMark) written() { m.finished.Add(1) }

// point は、バックアップを取り始める前に呼ぶ（書き終えた数を先に読むので、書いている途中の物があれば 2 つが違う）
func (m *backupMark) point() markPoint {
	f := m.finished.Load()
	return markPoint{started: m.started.Load(), finished: f}
}

// leaveAfter は、p から取ったバックアップ name に、取り始めた時に書いている途中の物が無く、そのあと書き始めていなければ、印を残す
func (m *backupMark) leaveAfter(name string, p markPoint) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if p.started != p.finished || m.started.Load() != p.started {
		return
	}
	if m.keep.leave(name) == nil {
		m.maybe = true
	}
}

// WrittenSinceBackup は、データベース store が、dir の最後の毎日の分（今すぐ取った物も）のあとに書かれたか。
// 常駐が開いた直後に見る。最後の分が無い・形が今と違う・印がその分の物でなければ、書かれた物と見る（多めに取る側に倒す）
func WrittenSinceBackup(store Storage, dir string) (bool, error) {
	last, err := lastDailyBackup(dir)
	if err != nil || last.Name == "" {
		return true, err
	}
	if last.Form != DataVersion() {
		return true, nil
	}
	s, ok := store.(*sqlStorage)
	if !ok || s.db.mark == nil {
		return true, nil
	}
	name, err := s.db.mark.keep.read()
	if err != nil {
		return true, err
	}
	return name != last.Name, nil
}

// markKey は、PostgreSQL の印の matomezu_meta の key
const markKey = "unwritten_since"

// pgMark は、PostgreSQL の印（matomezu_meta の 1 行）。つなぎの元を直に使い、書いた数に数えない
type pgMark struct{ db *sql.DB }

func (m pgMark) read() (string, error) {
	var v string
	err := m.db.QueryRow(`SELECT value FROM `+metaTable+` WHERE key = $1`, markKey).Scan(&v)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return v, err
}

func (m pgMark) leave(name string) error {
	_, err := m.db.Exec(`INSERT INTO `+metaTable+` (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, markKey, name)
	return err
}

func (m pgMark) remove() error {
	// written_at は、時刻で比べていた版の印
	_, err := m.db.Exec(`DELETE FROM `+metaTable+` WHERE key IN ($1, 'written_at')`, markKey)
	return err
}

// markFileSuffix は、SQLite の印のファイルの、データのファイルの名前に足す物
const markFileSuffix = ".unwritten-since"

// fileMark は、SQLite の印（データのファイルの横のファイル。データの中に置くと、印を書くことが書いた数に入る）
type fileMark struct{ path string }

func (m fileMark) read() (string, error) {
	b, err := os.ReadFile(m.path)
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	return string(b), err
}

func (m fileMark) leave(name string) error {
	tmp := m.path + ".part"
	if err := os.WriteFile(tmp, []byte(name), 0o600); err != nil {
		os.Remove(tmp)
		return err
	}
	if err := os.Rename(tmp, m.path); err != nil {
		os.Remove(tmp)
		return err
	}
	return nil
}

func (m fileMark) remove() error {
	if err := os.Remove(m.path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}
