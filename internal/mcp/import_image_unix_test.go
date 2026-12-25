//go:build unix

package mcp

import (
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

// 書き手のいない名前付きパイプを、開いて待つことなく断る
func TestImportImageRefusesFIFO(t *testing.T) {
	path := filepath.Join(t.TempDir(), "picture.png")
	if err := syscall.Mkfifo(path, 0600); err != nil {
		t.Fatal(err)
	}
	if _, refusal := readImageFile(path); !strings.Contains(refusal, "is not a regular file") {
		t.Fatalf("refusal = %q", refusal)
	}
}
