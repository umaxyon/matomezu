package main

import (
	"fmt"
	"os"
	"time"

	"github.com/umaxyon/matomezu/internal/backup"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/storage"
)

type restoreCmd struct {
	Number int `arg:"" optional:"" help:"The number of the backup to restore, as the list shows it. Without it, list the backups."`
}

// restoreKinds は、一覧に出すきっかけの言い方
var restoreKinds = map[string]string{
	storage.BackupDaily:         "daily",
	storage.BackupManual:        "taken by hand",
	storage.BackupBeforeForm:    "before the data changed its form",
	storage.BackupBeforeRestore: "before restoring",
}

// Run は、番号が無ければバックアップを新しい順に番号付きで並べる。番号があれば、常駐が動いていれば止め、
// 今のデータを「戻す前」のバックアップに取ってからその番号のバックアップに差し替え、動いていたなら立て直す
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
	all, err := backup.List(h.BackupsDir())
	if err != nil {
		return err
	}
	if c.Number == 0 {
		return listBackups(h, all)
	}
	if c.Number < 1 || c.Number > len(all) {
		return fmt.Errorf("there is no backup %d: run matomezu restore to list them", c.Number)
	}
	e := all[c.Number-1]
	if e.Form > storage.DataVersion() {
		return fmt.Errorf("backup %d was taken by a newer matomezu: update matomezu to restore it", c.Number)
	}
	s, err := running(h)
	if err != nil {
		return err
	}
	if s != nil {
		fmt.Fprintln(os.Stderr, "stopping the server of", residentDir(h))
		if err := stopServer(h, s); err != nil {
			return err
		}
	}
	if err := backup.Restore(h.DataPath(), h.BackupsDir(), e, time.Now()); err != nil {
		return err
	}
	fmt.Fprintf(os.Stderr, "restored the data of %s (the data before it is kept as a backup)\n", e.At.Local().Format("2006-01-02 15:04"))
	fmt.Fprintln(os.Stderr, "Tell the AIs working with matomezu what changed: their conversations and memories are not restored.")
	if s == nil {
		return nil
	}
	started, err := ensure(h, devHere(serverFlags{}))
	if err != nil {
		return err
	}
	fmt.Println(started.URL)
	return nil
}

func listBackups(h *home.Home, all []backup.Entry) error {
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
		fmt.Printf("%3d  %s  %-34s %5.1f MB%s\n", i+1, e.At.Local().Format("2006-01-02 15:04"), restoreKinds[e.Kind], float64(e.Size)/(1<<20), newer)
	}
	fmt.Fprintln(os.Stderr, "Run matomezu restore <number> to restore one.")
	return nil
}
