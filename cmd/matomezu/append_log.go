package main

import (
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// appendLog は、保管庫フォルダ dir のログ file に、時刻を付けた 1 行 line を足す（書けなければ捨てる）
func appendLog(dir, file, line string) {
	f, err := os.OpenFile(filepath.Join(dir, file), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer f.Close()
	fmt.Fprintf(f, "%s %s\n", time.Now().UTC().Format(time.RFC3339), line)
}
