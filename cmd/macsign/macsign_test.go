package main

import (
	"bytes"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
)

// buildDarwin は、小さな Go の実行ファイルを、arch の Mac 向けにクロスビルドする
func buildDarwin(t *testing.T, arch string) []byte {
	t.Helper()
	dir := t.TempDir()
	src := filepath.Join(dir, "main.go")
	if err := os.WriteFile(src, []byte("package main\n\nfunc main() { println(\"signed\") }\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	exe := filepath.Join(dir, "exe")
	cmd := exec.Command("go", "build", "-o", exe, src)
	cmd.Env = append(os.Environ(), "GOOS=darwin", "GOARCH="+arch, "CGO_ENABLED=0", "GOFLAGS=")
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("go build: %v\n%s", err, out)
	}
	b, err := os.ReadFile(exe)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// arm64: Go のリンカと同じ署名を作る（同じ識別子で署名し直すと、同じバイトになる）。amd64: リンカは署名しないので、署名を足す。
// どちらも、識別子を変えた物は codesign が確かめて通り、この Mac と同じ CPU の物は動く
func TestResign(t *testing.T) {
	t.Parallel()
	for _, arch := range []string{"arm64", "amd64"} {
		t.Run(arch, func(t *testing.T) {
			t.Parallel()
			b := buildDarwin(t, arch)
			if arch == "arm64" {
				if id, ok := ident(b); !ok || id != "a.out" {
					t.Fatalf("the linker signed with %q", id)
				}
				same, err := resign(b, "a.out")
				if err != nil {
					t.Fatal(err)
				}
				if !bytes.Equal(same, b) {
					t.Fatal("signing again with the same identifier changed the file")
				}
			} else if _, ok := ident(b); ok {
				t.Fatal("the linker signed an amd64 file")
			}
			got, err := resign(b, "matomezu")
			if err != nil {
				t.Fatal(err)
			}
			if id, ok := ident(got); !ok || id != "matomezu" {
				t.Fatalf("signed with %q", id)
			}
			if arch == "amd64" { // 足した署名を、もう一度書き直す道
				again, err := resign(got, "matomezu")
				if err != nil {
					t.Fatal(err)
				}
				if !bytes.Equal(again, got) {
					t.Fatal("signing a signed file again with the same identifier changed it")
				}
			}
			if runtime.GOOS != "darwin" {
				return
			}
			exe := filepath.Join(t.TempDir(), "matomezu")
			if err := os.WriteFile(exe, got, 0o755); err != nil {
				t.Fatal(err)
			}
			if out, err := exec.Command("/usr/bin/codesign", "-v", "--strict", exe).CombinedOutput(); err != nil {
				t.Fatalf("codesign -v: %v\n%s", err, out)
			}
			out, _ := exec.Command("/usr/bin/codesign", "-dv", exe).CombinedOutput()
			if !bytes.Contains(out, []byte("Identifier=matomezu\n")) {
				t.Fatalf("codesign -dv:\n%s", out)
			}
			if arch != runtime.GOARCH {
				return
			}
			if out, err := exec.Command(exe).CombinedOutput(); err != nil || string(out) != "signed\n" {
				t.Fatalf("run: %v %q", err, out)
			}
		})
	}
}

// 道具はファイルを入れ替えで書き、実行の許可を残す
func TestResignFile(t *testing.T) {
	t.Parallel()
	exe := filepath.Join(t.TempDir(), "exe")
	if err := os.WriteFile(exe, buildDarwin(t, "arm64"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := resignFile(exe, "matomezu"); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(exe)
	if err != nil {
		t.Fatal(err)
	}
	if id, ok := ident(b); !ok || id != "matomezu" {
		t.Fatalf("signed with %q", id)
	}
	info, err := os.Stat(exe)
	if err != nil {
		t.Fatal(err)
	}
	// Windows のファイルは実行の許可を持たない
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0o755 {
		t.Fatalf("mode %v", info.Mode().Perm())
	}
	entries, _ := os.ReadDir(filepath.Dir(exe))
	if len(entries) != 1 {
		t.Fatalf("left %d files", len(entries))
	}
}

// Mach-O でない物は付け直さない
func TestResignRefusesWhatItCannotSign(t *testing.T) {
	t.Parallel()
	if _, err := resign([]byte("not a mach-o"), "matomezu"); err == nil {
		t.Fatal("signed something that is not a Mach-O file")
	}
}
