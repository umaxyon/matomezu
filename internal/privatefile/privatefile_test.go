package privatefile

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// 作ったファイルはほかの利用者が触れず、自分は読み書きできる。在るファイルは断り、中身を残す
func TestCreate(t *testing.T) {
	path := filepath.Join(openDir(t), "x")
	if err := Create(path); err != nil {
		t.Fatal(err)
	}
	wantOnlyMine(t, path)
	if err := os.WriteFile(path, []byte("mine"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := Create(path); !errors.Is(err, os.ErrExist) {
		t.Errorf("Create over a file = %v, want os.ErrExist", err)
	}
	if b, err := os.ReadFile(path); err != nil || string(b) != "mine" {
		t.Errorf("the file = %q, %v", b, err)
	}
}

// ほかの利用者も読めるファイルを直しても、自分は読み書きでき、名前を変えても直ったまま
func TestRestrict(t *testing.T) {
	dir := openDir(t)
	path, moved := filepath.Join(dir, "x"), filepath.Join(dir, "y")
	if err := os.WriteFile(path, []byte("mine"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(path, 0o644); err != nil {
		t.Fatal(err)
	}
	wantOpen(t, path)
	for range 2 {
		if err := Restrict(path); err != nil {
			t.Fatal(err)
		}
		wantOnlyMine(t, path)
	}
	if err := os.Rename(path, moved); err != nil {
		t.Fatal(err)
	}
	wantOnlyMine(t, moved)
	if err := os.WriteFile(moved, []byte("again"), 0o600); err != nil {
		t.Error(err)
	}
}

// 無ければ作り、在れば中身を替える。別名のファイルは残さない。置き換えられなければ、前の物を残して誤りを返す
func TestReplace(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "kept")
	for _, want := range []string{"one", "two"} {
		if err := Replace(path, []byte(want)); err != nil {
			t.Fatal(err)
		}
		if got, err := os.ReadFile(path); err != nil || string(got) != want {
			t.Fatalf("got %q, %v", got, err)
		}
	}
	if err := os.WriteFile(path+".tmp", nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(path+".tmp", 0o644); err != nil {
		t.Fatal(err)
	}
	if err := Replace(path, []byte("three")); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(path); err != nil || runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Fatalf("got %v, %v", info, err)
	}
	blocked := filepath.Join(dir, "blocked")
	if err := os.MkdirAll(filepath.Join(blocked, "inside"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := Replace(blocked, []byte("x")); err == nil {
		t.Fatal("replaced a folder that is not empty")
	}
	if _, err := os.Stat(filepath.Join(blocked, "inside")); err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{path, blocked} {
		if _, err := os.Stat(p + ".tmp"); !os.IsNotExist(err) {
			t.Fatalf("left %s.tmp: %v", p, err)
		}
	}
}

// ふつうに作ったフォルダ（親の許可を継ぐ）でなく、自分だけの許可で作ったフォルダを使う
func TestMakeDir(t *testing.T) {
	dir := filepath.Join(openDir(t), "new", "run")
	for range 2 {
		if err := MakeDir(dir); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(dir, "x"), nil, 0o600); err != nil {
		t.Errorf("cannot write in it: %v", err)
	}
	openToOthers(t, dir)
	if err := MakeDir(dir); err == nil {
		t.Error("took a folder others can read")
	}
}

// 無いフォルダは、開いた親の中でも自分だけの物として作り、中に作る物も守る。在るフォルダは、開いていても断らず変えない
func TestCreateDir(t *testing.T) {
	dir := filepath.Join(openDir(t), "vault")
	if err := CreateDir(dir); err != nil {
		t.Fatal(err)
	}
	wantOnlyMine(t, dir)
	inner := filepath.Join(dir, "x")
	if err := os.WriteFile(inner, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	wantOnlyMine(t, inner)
	openToOthers(t, dir)
	if err := CreateDir(dir); err != nil {
		t.Fatal(err)
	}
	wantOpen(t, dir)
}

func wantOnlyMine(t *testing.T, path string) {
	t.Helper()
	if othersCan(t, path) {
		t.Errorf("others can use %s", filepath.Base(path))
	}
}

func wantOpen(t *testing.T, path string) {
	t.Helper()
	if !othersCan(t, path) {
		t.Fatalf("others cannot use %s from the start: the test tells nothing", filepath.Base(path))
	}
}
