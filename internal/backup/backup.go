// Package backup は、データのバックアップを取る・並べる・古い物を消す・バックアップから戻す。
// バックアップは 1 つのフォルダに、きっかけ・取った時刻・データの形の番号を名前に入れたファイル（storage.BackupName）で置く
package backup

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/internal/storage"
)

// Entry はフォルダの中のバックアップ 1 つ
type Entry struct {
	Name string    // ファイル名
	Kind string    // きっかけ（storage.BackupDaily など）
	At   time.Time // 取った時刻
	Form int       // データの形の番号
	Size int64     // 大きさ（バイト）
}

var namePattern = regexp.MustCompile(`^([a-z-]+)-(\d{8}-\d{6})-v(\d+)\.db$`)

// Path は、置き場 dir にあるこのバックアップのファイル
func (e Entry) Path(dir string) string { return filepath.Join(dir, e.Name) }

// List は、フォルダ dir のバックアップを新しい順に返す（フォルダが無ければ空。名前の形の違うファイルは数えない）
func List(dir string) ([]Entry, error) {
	files, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	out := []Entry{}
	for _, f := range files {
		m := namePattern.FindStringSubmatch(f.Name())
		if m == nil || f.IsDir() {
			continue
		}
		at, err := time.Parse("20060102-150405", m[2])
		if err != nil {
			continue
		}
		form, _ := strconv.Atoi(m[3])
		info, err := f.Info()
		if err != nil {
			return nil, err
		}
		out = append(out, Entry{Name: f.Name(), Kind: m[1], At: at, Form: form, Size: info.Size()})
	}
	slices.SortFunc(out, func(a, b Entry) int { return b.At.Compare(a.At) })
	return out, nil
}

// Take は、store の今のデータを、きっかけ kind のバックアップとして dir に取る（写し終えるまでは別の名前で書き、終えてから名前を付ける）
func Take(store storage.Storage, dir, kind string, now time.Time) (Entry, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return Entry{}, err
	}
	name := storage.BackupName(kind, now, storage.DataVersion())
	tmp := filepath.Join(dir, "."+name+".part")
	os.Remove(tmp)
	if err := store.BackupTo(tmp); err != nil {
		os.Remove(tmp)
		return Entry{}, fmt.Errorf("back up the data: %w", err)
	}
	if err := os.Rename(tmp, filepath.Join(dir, name)); err != nil {
		os.Remove(tmp)
		return Entry{}, err
	}
	info, err := os.Stat(filepath.Join(dir, name))
	if err != nil {
		return Entry{}, err
	}
	return Entry{Name: name, Kind: kind, At: now.UTC().Truncate(time.Second), Form: storage.DataVersion(), Size: info.Size()}, nil
}

// Prune は、dir のきっかけが kinds のどれかのバックアップを、まとめて新しい keep 個だけ残して消す
func Prune(dir string, keep int, kinds ...string) error {
	all, err := List(dir)
	if err != nil {
		return err
	}
	n := 0
	for _, e := range all {
		if !slices.Contains(kinds, e.Kind) {
			continue
		}
		if n++; n > keep {
			if err := os.Remove(filepath.Join(dir, e.Name)); err != nil {
				return err
			}
		}
	}
	return nil
}

// KeepBeforeChange は、「データの形が変わる前」「戻す前」のバックアップを、それぞれ残す数
const KeepBeforeChange = 3

// ErrNewerForm は、今の matomezu より新しい版が書いたデータのバックアップを戻そうとした
var ErrNewerForm = errors.New("the backup was taken by a newer matomezu")

// Restore は、止まっている常駐のデータ dataPath を、データのファイル src（dir のバックアップか、書き出したファイル）に差し替える。
// 差し替える前に、今のデータを dir に「戻す前」のバックアップとして取る（今のデータが壊れて開けなければ、ファイルをそのまま写す）
func Restore(dataPath, dir, src string, now time.Time) error {
	form, err := storage.FormOf(src)
	if err != nil {
		return err
	}
	if form > storage.DataVersion() {
		return ErrNewerForm
	}
	if _, err := os.Stat(dataPath); err == nil {
		dst := filepath.Join(dir, storage.BackupName(storage.BackupBeforeRestore, now, formOr(dataPath)))
		if err := storage.CopyData(dataPath, dst); err != nil {
			os.Remove(dst)
			if err := copyFile(dataPath, dst); err != nil {
				return fmt.Errorf("back up the data before restoring: %w", err)
			}
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	next := dataPath + ".restoring"
	if err := copyFile(src, next); err != nil {
		os.Remove(next)
		return err
	}
	for _, side := range []string{"-wal", "-shm"} {
		if err := os.Remove(dataPath + side); err != nil && !errors.Is(err, os.ErrNotExist) {
			os.Remove(next)
			return err
		}
	}
	if err := os.Rename(next, dataPath); err != nil {
		os.Remove(next)
		return err
	}
	return Prune(dir, KeepBeforeChange, storage.BackupBeforeRestore)
}

// formOr は、ファイル path のデータの形の番号（読めなければ 0）
func formOr(path string) int {
	form, err := storage.FormOf(path)
	if err != nil {
		return 0
	}
	return form
}

func copyFile(src, dst string) error {
	b, err := os.ReadFile(src)
	if err != nil {
		return err
	}
	return os.WriteFile(dst, b, 0o600)
}

// KeepDaily は、毎日の分（今すぐ取った物も数える）を残す数の既定
const KeepDaily = 7

// Daily は、前に取ってから書き込みがあれば、日が変わって最初に見たときに 1 回取る物（離れていて書き込みの無い日は取らない）。
// 利用者が今すぐ取る物も、毎日の分と合わせて数えるので、ここで取る
type Daily struct {
	mu    sync.Mutex
	Store storage.Storage
	Dir   string
	Keep  int
	seen  int64 // 前に見た、書いた行の数（Store.Changes）
	dirty bool  // 前に取ってから書き込みがあった
}

// NewDaily は、常駐が開いたデータ store の Daily。dirty は、開く前のデータのファイルに、最後の毎日の分より後の書き込みがあったか
func NewDaily(store storage.Storage, dir string, dirty bool) (*Daily, error) {
	n, err := store.Changes()
	if err != nil {
		return nil, err
	}
	return &Daily{Store: store, Dir: dir, Keep: KeepDaily, seen: n, dirty: dirty}, nil
}

// Tick は、書き込みがあり、今日（now の土地の日付）の毎日の分も今すぐ取った物も無ければ、取って古い物を消す
func (d *Daily) Tick(now time.Time) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	n, err := d.Store.Changes()
	if err != nil {
		return err
	}
	if n != d.seen {
		d.seen, d.dirty = n, true
	}
	if !d.dirty {
		return nil
	}
	last, err := lastDaily(d.Dir)
	if err != nil {
		return err
	}
	if !last.IsZero() && sameDay(last.In(now.Location()), now) {
		return nil
	}
	if _, err := Take(d.Store, d.Dir, storage.BackupDaily, now); err != nil {
		return err
	}
	d.dirty = false
	return Prune(d.Dir, d.Keep, storage.BackupDaily, storage.BackupManual)
}

// TakeNow は、利用者が頼んだ今すぐの分を取り、毎日の分と合わせて古い物を消す
func (d *Daily) TakeNow(now time.Time) (Entry, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	e, err := Take(d.Store, d.Dir, storage.BackupManual, now)
	if err != nil {
		return Entry{}, err
	}
	if n, err := d.Store.Changes(); err == nil {
		d.seen, d.dirty = n, false
	}
	return e, Prune(d.Dir, d.Keep, storage.BackupDaily, storage.BackupManual)
}

// ChangedSince は、データのファイル dataPath（WAL も）が、dir の最後の毎日の分（今すぐ取った物も）より後に書かれたか。
// 常駐がデータを開く前に見る（開くと整えるので、ファイルの時刻が変わる）
func ChangedSince(dataPath, dir string) (bool, error) {
	last, err := lastDaily(dir)
	if err != nil || last.IsZero() {
		return true, err
	}
	for _, p := range []string{dataPath, dataPath + "-wal"} {
		info, err := os.Stat(p)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return true, err
		}
		if info.ModTime().After(last.Add(time.Second)) {
			return true, nil
		}
	}
	return false, nil
}

// lastDaily は、dir の最後の毎日の分（今すぐ取った物も）を取った時刻（無ければゼロ）
func lastDaily(dir string) (time.Time, error) {
	all, err := List(dir)
	if err != nil {
		return time.Time{}, err
	}
	for _, e := range all {
		if e.Kind == storage.BackupDaily || e.Kind == storage.BackupManual {
			return e.At, nil
		}
	}
	return time.Time{}, nil
}

func sameDay(a, b time.Time) bool {
	ay, am, ad := a.Date()
	by, bm, bd := b.Date()
	return ay == by && am == bm && ad == bd
}
