package mcp

import (
	"path/filepath"
	"strings"
	"testing"
)

// 実際の共有に触れず、ファイルを調べる前のパスの判定を確かめる
func TestImportImageWindowsPaths(t *testing.T) {
	for _, path := range []string{
		`\\localhost\share\image.png`,
		`//localhost/share/image.png`,
		`\\?\UNC\localhost\share\image.png`,
		`\\.\pipe\image`,
		`\\wsl.localhost.invalid\share\image.png`,
		`\\wsl$other\share\image.png`,
	} {
		if _, err := imageFilePath(path); err == nil {
			t.Errorf("accepted %q", path)
		}
	}
	for _, path := range []string{`\\wsl.localhost\Ubuntu\image.png`, `//WSL$/Ubuntu/image.png`, `image.png`} {
		if full, err := imageFilePath(path); err != nil || !filepath.IsAbs(full) {
			t.Errorf("%q: %q, %v", path, full, err)
		}
	}
	if _, refusal := readImageFile(`\\localhost\share\image.png`); !strings.HasPrefix(refusal, "cannot-read: only local") {
		t.Errorf("refusal = %q", refusal)
	}
}
