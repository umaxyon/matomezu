package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	opencodeprogram "github.com/umaxyon/matomezu/clients/opencode/program"
)

// 前の見張りの終わった訳は、保管庫フォルダのログに 1 行で 1 度だけ残し、環境変数を消す
func TestOpencodeWatchLogsHowTheLastOneEnded(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("MATOMEZU_HOME", dir)
	t.Setenv(opencodeprogram.WatchEndedEnv, "ran 300ms: exit status 5;\nlast output: a")
	logOpencodeWatchEnded()
	logOpencodeWatchEnded()
	b, err := os.ReadFile(filepath.Join(dir, opencodeWatchLogFile))
	if err != nil {
		t.Fatal(err)
	}
	if got := string(b); strings.Count(got, "\n") != 1 || !strings.HasSuffix(got, " ran 300ms: exit status 5; last output: a\n") {
		t.Errorf("log = %q", got)
	}
	if _, ok := os.LookupEnv(opencodeprogram.WatchEndedEnv); ok {
		t.Error("the variable is still set")
	}
}
