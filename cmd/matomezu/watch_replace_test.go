package main

import (
	"os"
	"path/filepath"
	"testing"
)

// watch は、同じ場所に置き直された本体にも、別の場所（別の版のフォルダ）の今入っている本体にも入れ替わり、同じファイルや無い場所には入れ替わらない
func TestWatchIsReplacedByTheInstalledExecutable(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	write := func(path, body string) {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(body), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	old := filepath.Join(dir, "1.0.0", "matomezu")
	write(old, "old")
	running := executableAt(old)
	if _, ok := running.replacedBy(old); ok {
		t.Fatal("replaced by the same file")
	}
	if _, ok := running.replacedBy(filepath.Join(dir, "missing")); ok {
		t.Fatal("replaced by a missing file")
	}
	newer := filepath.Join(dir, "1.1.0", "matomezu")
	write(newer, "new")
	if got, ok := running.replacedBy(newer); !ok || got != newer {
		t.Fatalf("another version = %q %v", got, ok)
	}
	// 同じ場所に新しいファイルを移して置く（開発の取り込み）
	write(old+".new", "new")
	if err := os.Rename(old+".new", old); err != nil {
		t.Fatal(err)
	}
	if got, ok := running.replacedBy(old); !ok || got != old {
		t.Fatalf("the same place = %q %v", got, ok)
	}
}
