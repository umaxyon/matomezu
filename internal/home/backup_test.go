package home

import (
	"testing"
	"time"
)

// 設定のファイルが無ければ既定（毎日取る・7 つ残す・既定の置き場）。書いた物を読み、置き場はそれを使う
func TestBackupSettings(t *testing.T) {
	h := &Home{Dir: t.TempDir()}
	s, err := h.ReadBackupSettings()
	if err != nil || s != (BackupSettings{Daily: BackupDailyOn, Keep: BackupKeepDefault}) || h.BackupsDir() != h.DefaultBackupsDir() {
		t.Fatalf("default = %+v, %v, %s", s, err, h.BackupsDir())
	}
	want := BackupSettings{Daily: BackupDailyOff, Keep: 3, Dir: "/elsewhere"}
	if err := h.WriteBackupSettings(want); err != nil {
		t.Fatal(err)
	}
	if s, err := h.ReadBackupSettings(); err != nil || s != want || h.BackupsDir() != "/elsewhere" {
		t.Fatalf("read = %+v, %v, %s", s, err, h.BackupsDir())
	}
	r1, _ := h.ReadRestored()
	at := time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)
	if err := h.MarkRestored(at, ""); err != nil {
		t.Fatal(err)
	}
	r2, _ := h.ReadRestored()
	if r2.Mark == "" || r2.Mark == r1.Mark || !r2.At.Equal(at) || r2.Told {
		t.Fatalf("restored %+v -> %+v", r1, r2)
	}
	if err := h.RestoredTold(); err != nil {
		t.Fatal(err)
	}
	if r3, _ := h.ReadRestored(); r3.Mark != r2.Mark || !r3.Told {
		t.Fatalf("told: %+v", r3)
	}
}
