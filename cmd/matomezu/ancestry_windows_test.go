package main

import (
	"os"
	"testing"

	"golang.org/x/sys/windows"
)

// 普通の権限では開けない OS のプロセスも引け、起動した時は GetProcessTimes と同じ数になる
func TestProcessesReadsWithoutOpening(t *testing.T) {
	all, err := processes()
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, p := range all {
		if procName(p.name) == "services" {
			found = p.parent > 0 && p.started > 0
		}
	}
	if !found {
		t.Error("services.exe was not read")
	}
	var created, exited, kernel, user windows.Filetime
	if err := windows.GetProcessTimes(windows.CurrentProcess(), &created, &exited, &kernel, &user); err != nil {
		t.Fatal(err)
	}
	if want := int64(created.HighDateTime)<<32 | int64(created.LowDateTime); all[os.Getpid()].started != want {
		t.Errorf("started = %d, want %d", all[os.Getpid()].started, want)
	}
}
