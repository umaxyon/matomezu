// バックアップ: データのバックアップを取る・並べる・古い物を消す・バックアップから戻す。
// バックアップは 1 つのフォルダに、きっかけ・取った時刻・データの形の番号を名前に入れたファイル（BackupName）で置く
package storage

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/internal/privatefile"
)

// BackupEntry はフォルダの中のバックアップ 1 つ
type BackupEntry struct {
	Name string    // ファイル名
	Kind string    // きっかけ（BackupDaily など）
	At   time.Time // 取った時刻
	Form int       // データの形の番号
	Size int64     // 大きさ（バイト）
}

var backupNamePattern = regexp.MustCompile(`^([a-z-]+)-(\d{8}-\d{6})-v(\d+)\.db$`)

// ErrBackupsDirNotWritable は、置き場にするフォルダに書けない
var ErrBackupsDirNotWritable = errors.New("cannot write to the folder")

// CheckBackupsDir は、フォルダ dir を置き場にできるか: 絶対パスで、無ければ作れ、ファイルを書けるか
func CheckBackupsDir(dir string) error {
	if !filepath.IsAbs(dir) {
		return fmt.Errorf("%w: %s is not an absolute path", ErrBackupsDirNotWritable, dir)
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return fmt.Errorf("%w: %v", ErrBackupsDirNotWritable, err)
	}
	f, err := os.CreateTemp(dir, ".check-*")
	if err != nil {
		return fmt.Errorf("%w: %v", ErrBackupsDirNotWritable, err)
	}
	name := f.Name()
	f.Close()
	return os.Remove(name)
}

// Path は、置き場 dir にあるこのバックアップのファイル
func (e BackupEntry) Path(dir string) string { return filepath.Join(dir, e.Name) }

// BackupTakenAt は、データのファイル path の時点: バックアップの名前の形なら取った時刻、ほかはファイルを書いた時刻
func BackupTakenAt(path string) time.Time {
	if m := backupNamePattern.FindStringSubmatch(filepath.Base(path)); m != nil {
		if at, err := time.Parse("20060102-150405", m[2]); err == nil {
			return at
		}
	}
	if info, err := os.Stat(path); err == nil {
		return info.ModTime()
	}
	return time.Time{}
}

// ListBackups は、フォルダ dir のバックアップを新しい順に返す（フォルダが無ければ空。名前の形の違うファイルは数えない）
func ListBackups(dir string) ([]BackupEntry, error) {
	files, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	out := []BackupEntry{}
	for _, f := range files {
		m := backupNamePattern.FindStringSubmatch(f.Name())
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
		out = append(out, BackupEntry{Name: f.Name(), Kind: m[1], At: at, Form: form, Size: info.Size()})
	}
	slices.SortFunc(out, func(a, b BackupEntry) int { return b.At.Compare(a.At) })
	return out, nil
}

// partSuffix は、写している途中のバックアップのファイル名（頭に . ）の終わり
const partSuffix = ".part"

// writeBackup は、dir にバックアップ name を置き、そのパスを返す（dir が無ければ作る）。write には途中の名前のパスを渡し、書き終えてから name にする
// （途中で常駐が止まっても、書きかけの物は一覧に出ず、残す数にも入らない）
func writeBackup(dir, name string, write func(path string) error) (string, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	tmp, path := filepath.Join(dir, "."+name+partSuffix), filepath.Join(dir, name)
	os.Remove(tmp)
	err := write(tmp)
	if err == nil {
		err = os.Rename(tmp, path)
	}
	if err != nil {
		os.Remove(tmp)
		return "", err
	}
	return path, nil
}

// unfinishedAfter は、書きかけのバックアップを、前の回が途中で止まって残した物とみなす、最後に書いてからの長さ
// （置き場はほかの保管庫と同じフォルダにもできるので、そこで今書いている物を消さない）
const unfinishedAfter = 24 * time.Hour

// RemoveUnfinishedBackups は、置き場 dir に、途中で止まって残った書きかけのバックアップ（と、その SQLite の付き物）を消す。
// 名前を付け終えたバックアップと、ほかのファイルは変えない。消せない物があっても、残りを消してから、その訳を返す
func RemoveUnfinishedBackups(dir string, now time.Time) error {
	files, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var errs []error
	for _, f := range files {
		name, part, ok := strings.Cut(f.Name(), partSuffix)
		if !ok || !slices.Contains([]string{"", "-journal", "-wal", "-shm"}, part) || !strings.HasPrefix(name, ".") ||
			!backupNamePattern.MatchString(name[1:]) || !f.Type().IsRegular() {
			continue
		}
		if info, err := f.Info(); err != nil || now.Sub(info.ModTime()) < unfinishedAfter {
			continue
		}
		errs = append(errs, os.Remove(filepath.Join(dir, f.Name())))
	}
	return errors.Join(errs...)
}

// TakeBackup は、store の今のデータを、きっかけ kind のバックアップとして dir に取る
func TakeBackup(store Storage, dir, kind string, now time.Time) (BackupEntry, error) {
	name := BackupName(kind, now, DataVersion())
	// 毎日の分・今すぐの分は、取る間に書かなければ、書いていない印を残す（WrittenSinceBackup）
	var mark *backupMark
	if s, ok := store.(*sqlStorage); ok && (kind == BackupDaily || kind == BackupManual) {
		mark = s.db.mark
	}
	var p markPoint
	if mark != nil {
		p = mark.point()
	}
	path, err := writeBackup(dir, name, store.BackupTo)
	if err != nil {
		return BackupEntry{}, fmt.Errorf("back up the data: %w", err)
	}
	info, err := os.Stat(path)
	if err != nil {
		return BackupEntry{}, err
	}
	if mark != nil {
		mark.leaveAfter(name, p)
	}
	return BackupEntry{Name: name, Kind: kind, At: now.UTC().Truncate(time.Second), Form: DataVersion(), Size: info.Size()}, nil
}

// PruneBackups は、dir のきっかけが kinds のどれかのバックアップを、まとめて新しい keep 個だけ残して消す
func PruneBackups(dir string, keep int, kinds ...string) error {
	all, err := ListBackups(dir)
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

// RestoreData は、止まっている常駐のデータ dataPath を、データのファイル src（dir のバックアップか、書き出したファイル）に差し替える。
// 差し替える前に、今のデータを dir に「戻す前」のバックアップとして取る（今のデータが壊れて開けなければ、ファイルをそのまま写す）。
// 差し替える物の版は、今のデータが使った版の続きにする（AI が前に読んだ版と同じ番号で、別の中身を通さない。今のデータが壊れて開けなければ、進めない）。
// 失敗を返すのは、差し替えていないときだけ。古い「戻す前」のバックアップは消さない（呼ぶ側が PruneBackups で消す）。返すのは「戻す前」のバックアップのパス（今のデータが無ければ空）
func RestoreData(dataPath, dir, src string, now time.Time) (string, error) {
	form, err := FormOf(src)
	if err != nil {
		return "", err
	}
	if form > DataVersion() {
		return "", ErrNewerForm
	}
	next := dataPath + ".restoring"
	os.Remove(next) // 前のリストアが途中で止まって残した物
	if err := copyRestored(src, next); err != nil {
		os.Remove(next)
		return "", err
	}
	// 形の番号が -wal にだけ在ることがあるので、写した物でも見る
	if form, err := FormOf(next); err != nil || form > DataVersion() {
		os.Remove(next)
		if err != nil {
			return "", err
		}
		return "", ErrNewerForm
	}
	var used usedVersions
	before := ""
	if _, err := os.Stat(dataPath); err == nil {
		opens := false
		before, err = writeBackup(dir, BackupName(BackupBeforeRestore, now, formOrZero(dataPath)), func(path string) error {
			if CopyData(dataPath, path) == nil {
				opens = true
				return nil
			}
			os.Remove(path)
			return copyBackupPrivately(dataPath, path)
		})
		if err != nil {
			os.Remove(next)
			return "", fmt.Errorf("back up the data before restoring: %w", err)
		}
		if opens {
			if used, err = usedVersionsOf(dataPath); err != nil {
				os.Remove(next)
				return "", fmt.Errorf("read the versions of the data before restoring: %w", err)
			}
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		os.Remove(next)
		return "", err
	}
	if err := continueFileFrom(next, used); err != nil {
		os.Remove(next)
		return "", err
	}
	for _, side := range []string{"-wal", "-shm", markFileSuffix} {
		if err := os.Remove(dataPath + side); err != nil && !errors.Is(err, os.ErrNotExist) {
			os.Remove(next)
			return "", err
		}
	}
	if err := os.Rename(next, dataPath); err != nil {
		os.Remove(next)
		return "", err
	}
	return before, nil
}

// copyRestored は、戻す元 src を next へ写す。-wal が残っていれば（閉じずに止まった保管庫のファイル）、その中の書き込みも写す。
// 無ければファイルをそのまま写す（SQLite で開くと、書けないフォルダに在る物を戻せない）
func copyRestored(src, next string) error {
	if wal, err := os.Stat(src + "-wal"); err == nil && wal.Size() > 0 {
		return CopyData(src, next)
	}
	return copyBackupFile(src, next)
}

// formOrZero は、ファイル path のデータの形の番号（読めなければ 0）
func formOrZero(path string) int {
	form, err := FormOf(path)
	if err != nil {
		return 0
	}
	return form
}

// copyBackupPrivately は、ファイル src をそのまま、本人だけの新しいファイル dst へ写す。写せなければ dst を残さない
func copyBackupPrivately(src, dst string) error {
	if err := privatefile.Create(dst); err != nil {
		return err
	}
	if err := copyBackupFile(src, dst); err != nil {
		os.Remove(dst)
		return err
	}
	return nil
}

func copyBackupFile(src, dst string) error {
	b, err := os.ReadFile(src)
	if err != nil {
		return err
	}
	return os.WriteFile(dst, b, 0o600)
}

// DailyBackups は、前に取ってから書き込みがあれば、日が変わって最初に見たときに 1 回取る物（離れていて書き込みの無い日は取らない）。
// 利用者が今すぐ取る物も、毎日の分と合わせて数えるので、ここで取る
type DailyBackups struct {
	mu     sync.Mutex
	Store  Storage
	Policy func() BackupPolicy // 取るたびに読む、今の置き場と設定
	seen   int64               // 前に見た、書いた行の数（Store.Changes）
	dirty  bool                // 前に取ってから書き込みがあった
}

// BackupPolicy は、バックアップの置き場 Dir と、毎日の分（今すぐ取った物も数える）を残す数 Keep
type BackupPolicy struct {
	Dir  string
	Keep int
}

// NewDailyBackups は、常駐が開いたデータ store の DailyBackups。dirty は、最後の毎日の分のあとに書き込みがあったか（WrittenSinceBackup）
func NewDailyBackups(store Storage, policy func() BackupPolicy, dirty bool) (*DailyBackups, error) {
	n, err := store.Changes()
	if err != nil {
		return nil, err
	}
	return &DailyBackups{Store: store, Policy: policy, seen: n, dirty: dirty}, nil
}

// Tick は、毎日の分を取る設定で、書き込みがあり、今日（now の土地の日付）の毎日の分も今すぐ取った物も無ければ、取って古い物を消す
func (d *DailyBackups) Tick(now time.Time) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	n, err := d.Store.Changes()
	if err != nil {
		return err
	}
	if n != d.seen {
		d.seen, d.dirty = n, true
	}
	p := d.Policy()
	if !d.dirty {
		return nil
	}
	last, err := lastDailyBackup(p.Dir)
	if err != nil {
		return err
	}
	if last.Name != "" && sameLocalDay(last.At.In(now.Location()), now) {
		return nil
	}
	if _, err := TakeBackup(d.Store, p.Dir, BackupDaily, now); err != nil {
		return err
	}
	d.dirty = false
	return PruneBackups(p.Dir, p.Keep, BackupDaily, BackupManual)
}

// TakeNow は、利用者が頼んだ今すぐの分を取り、毎日の分と合わせて古い物を消す
func (d *DailyBackups) TakeNow(now time.Time) (BackupEntry, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	// 取る前に読む: 取っている間の書き込みは、取った物に入らない
	n, err := d.Store.Changes()
	if err != nil {
		return BackupEntry{}, err
	}
	p := d.Policy()
	e, err := TakeBackup(d.Store, p.Dir, BackupManual, now)
	if err != nil {
		return BackupEntry{}, err
	}
	d.seen, d.dirty = n, false
	return e, PruneBackups(p.Dir, p.Keep, BackupDaily, BackupManual)
}

// lastDailyBackup は、dir の最後の毎日の分（今すぐ取った物も）（無ければゼロの値）
func lastDailyBackup(dir string) (BackupEntry, error) {
	all, err := ListBackups(dir)
	if err != nil {
		return BackupEntry{}, err
	}
	for _, e := range all {
		if e.Kind == BackupDaily || e.Kind == BackupManual {
			return e, nil
		}
	}
	return BackupEntry{}, nil
}

func sameLocalDay(a, b time.Time) bool {
	ay, am, ad := a.Date()
	by, bm, bd := b.Date()
	return ay == by && am == bm && ad == bd
}
