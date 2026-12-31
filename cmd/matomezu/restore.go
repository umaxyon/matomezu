package main

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/storage"
)

type restoreCmd struct {
	Which string `arg:"" optional:"" help:"The number of the backup to restore, as the list shows it, or a data file (such as a backup copied from another folder) to replace the data with. Without it, list the backups."`
}

// restoreKinds は、一覧に出すきっかけの言い方
var restoreKinds = map[string]string{
	storage.BackupDaily:         "daily",
	storage.BackupManual:        "taken by hand",
	storage.BackupBeforeForm:    "before the data changed its form",
	storage.BackupBeforeRestore: "before restoring",
}

// Run は、引数が無ければバックアップを新しい順に番号付きで並べる。数字ならその番号のバックアップ、ほかはそのファイルを戻す物にし、
// 端末の利用者にその日時を見せて訊いてから（画面から頼まれた物は、画面で訊いてある）、常駐を止めて鍵を取り、今のデータを「リストアする前」のバックアップに取ってから差し替え、鍵を放してから、動いていたなら（止めきれなくても、差し替えられなくても）立て直す
func (c *restoreCmd) Run() error {
	useDevHere()
	h, err := openHome()
	if err != nil {
		return err
	}
	if u, err := h.ReadCounterpart(); err != nil {
		return err
	} else if u != nil {
		return fmt.Errorf("this vault uses the server of %s: restore its data there", counterpartName(*u))
	}
	return c.run(h, userTerminal())
}

func (c *restoreCmd) run(h *home.Home, t terminalIO) error {
	all, err := storage.ListBackups(h.BackupsDir())
	if err != nil {
		return err
	}
	if c.Which == "" {
		return listBackups(h, all)
	}
	fromServer := restoreFromServer(h)
	if !fromServer {
		if _, err := t.userOnly(""); err != nil {
			return err
		}
	}
	src, err := restoreSource(c.Which, h.BackupsDir(), all)
	if err != nil {
		return err
	}
	if form, err := storage.FormOf(src); err != nil {
		return err
	} else if form > storage.DataVersion() {
		return fmt.Errorf("%s was made by a newer matomezu: update matomezu to restore it", c.Which)
	}
	if !fromServer && !t.ask(restoreQuestion(src, h.BackupsDir(), all), false) {
		fmt.Fprintln(t.out, notDone)
		return nil
	}
	s, err := running(h)
	if err != nil {
		return err
	}
	lock, failed := stopForRestore(h)
	if failed == nil {
		failed = swapData(h, src, time.Now())
		if err := lock.Unlock(); err != nil {
			failed = errors.Join(failed, err)
		}
	}
	if failed == nil {
		fmt.Fprintf(os.Stderr, "restored the data of %s (the data before it is kept as a backup)\n", filepath.Base(src))
		fmt.Fprintln(os.Stderr, "The AIs working with matomezu are told when the server starts: their conversations and memories are not restored.")
	}
	if s == nil {
		return failed
	}
	started, err := startAfterRestore(h)
	if err != nil {
		return errors.Join(failed, err)
	}
	if failed != nil {
		// 画面から頼んだリストアなら、窓は立て直した常駐の一覧でできなかったと知る
		_, _ = call(started, http.MethodPost, "api/backup/restore-failed")
	}
	fmt.Println(started.URL)
	return failed
}

// stopForRestore と startAfterRestore は、リストアの前に常駐を止めて鍵を取るのと、あとに立て直すの（テストが替える）
var (
	stopForRestore    = stopAndLock
	startAfterRestore = func(h *home.Home) (*home.Server, error) { return ensure(h, devHere(serverFlags{})) }
)

// pruneBackups は、古いバックアップを消す（テストが失敗に替える）
var pruneBackups = storage.PruneBackups

// swapData は、止めた常駐のデータを src に入れ替え、入れ替えた印を残す（立った常駐が、窓に読み込み直させ、AI に知らせる）。
// 入れ替えられなければ、データも印もそのまま。入れ替えたあとに古いバックアップを消せなくても、失敗にしない
func swapData(h *home.Home, src string, now time.Time) error {
	if err := h.EnsureTemp(); err != nil {
		return fmt.Errorf("could not restore %s (the data is as it was): %w", filepath.Base(src), err)
	}
	before, err := restoreInto(h, src, now)
	if err != nil {
		return fmt.Errorf("could not restore %s (the data is as it was): %w", filepath.Base(src), err)
	}
	if err := h.MarkRestored(storage.BackupTakenAt(src), before); err != nil {
		return fmt.Errorf("restored the data, but the open screens and the AIs are not told of it: %w", err)
	}
	if err := pruneBackups(h.BackupsDir(), storage.KeepBeforeChange, storage.BackupBeforeRestore); err != nil {
		fmt.Fprintln(os.Stderr, "backup:", err)
	}
	return nil
}

// restoreSource は、引数 which が指す戻す物のファイル: 数字なら一覧 all のその番号のバックアップ、ほかはファイルのパス
func restoreSource(which, dir string, all []storage.BackupEntry) (string, error) {
	if n, err := strconv.Atoi(which); err == nil {
		if n < 1 || n > len(all) {
			return "", fmt.Errorf("there is no backup %d: run matomezu restore to list them", n)
		}
		return filepath.Join(dir, all[n-1].Name), nil
	}
	abs, err := filepath.Abs(which)
	if err != nil {
		return "", err
	}
	if _, err := os.Stat(abs); err != nil {
		return "", err
	}
	return abs, nil
}

// restoreQuestion は、src を戻す前に訊く文: 置き場 dir のバックアップの一覧 all に在れば、一覧と同じ日時ときっかけ、ほかはパスとファイルを書いた日時。
// 番号は、一覧を見てから打つまでにバックアップが増えるとずれるので、日時で確かめてもらう
func restoreQuestion(src, dir string, all []storage.BackupEntry) string {
	what := src
	if info, err := os.Stat(src); err == nil {
		what += " (file saved " + info.ModTime().Local().Format(backupTimeLayout) + ")"
	}
	for _, e := range all {
		if e.Path(dir) == src {
			what = fmt.Sprintf("the backup of %s (%s)", e.At.Local().Format(backupTimeLayout), restoreKinds[e.Kind])
		}
	}
	return fmt.Sprintf("Restore %s? The current data is kept as a backup first. [y/N] ", what)
}

// backupTimeLayout は、端末に出すバックアップの日時の書き方
const backupTimeLayout = "2006-01-02 15:04"

func listBackups(h *home.Home, all []storage.BackupEntry) error {
	if len(all) == 0 {
		fmt.Fprintln(os.Stderr, "no backups in", h.BackupsDir())
		return nil
	}
	fmt.Fprintln(os.Stderr, "backups in", h.BackupsDir()+":")
	for i, e := range all {
		newer := ""
		if e.Form > storage.DataVersion() {
			newer = " (taken by a newer matomezu: cannot be restored)"
		}
		fmt.Printf("%3d  %s  %-34s %5.1f MB%s\n", i+1, e.At.Local().Format(backupTimeLayout), restoreKinds[e.Kind], float64(e.Size)/(1<<20), newer)
	}
	fmt.Fprintln(os.Stderr, "Run matomezu restore <number> to restore one.")
	return nil
}

// restoreInto は、止めた常駐のデータベース（database.json が指す物）を src に入れ替え、「戻す前」のバックアップのパスを返す
func restoreInto(h *home.Home, src string, now time.Time) (string, error) {
	db, err := databaseOf(h)
	if err != nil {
		return "", err
	}
	if !db.IsPostgres() {
		return storage.RestoreData(db.SQLite, h.BackupsDir(), src, now)
	}
	return db.RestorePostgres(postgresOptions(h), h.BackupsDir(), src, now)
}

// restoreFromServerEnv は、画面で利用者が［リストア］を押して常駐が起動した restore に、常駐が合言葉を渡す環境変数
const restoreFromServerEnv = "MATOMEZU_RESTORE_FROM_SERVER"

// restoreFromServer は、この restore を、保管庫 h の今の常駐が画面の頼みで起動したか（渡された合言葉が常駐の物と同じか）
func restoreFromServer(h *home.Home) bool {
	token := os.Getenv(restoreFromServerEnv)
	if token == "" {
		return false
	}
	s, err := running(h)
	return err == nil && s != nil && s.Token == token
}
