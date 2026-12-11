package home

import "testing"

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
	m1, _ := h.RestoredMark()
	if err := h.MarkRestored(); err != nil {
		t.Fatal(err)
	}
	if m2, _ := h.RestoredMark(); m2 == "" || m2 == m1 {
		t.Fatalf("mark %q -> %q", m1, m2)
	}
}
