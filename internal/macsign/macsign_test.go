package macsign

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

// Go のリンカと同じ署名を作る（同じ識別子で署名し直すと、同じバイトになる）。識別子を変えた物は、codesign が確かめて通り、動く
func TestResign(t *testing.T) {
	t.Parallel()
	for _, arch := range []string{"arm64"} {
		t.Run(arch, func(t *testing.T) {
			t.Parallel()
			b := buildDarwin(t, arch)
			if id, ok := Ident(b); !ok || id != "a.out" {
				t.Fatalf("the linker signed with %q", id)
			}
			same, err := Resign(b, "a.out")
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(same, b) {
				t.Fatal("signing again with the same identifier changed the file")
			}
			got, err := Resign(b, "matomezu")
			if err != nil {
				t.Fatal(err)
			}
			if id, ok := Ident(got); !ok || id != "matomezu" {
				t.Fatalf("signed with %q", id)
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

// 署名の無い物（Go のリンカは amd64 の Mac 向けには署名しない）と Mach-O でない物は、付け直さない
func TestResignRefusesWhatItCannotSign(t *testing.T) {
	t.Parallel()
	if _, err := Resign([]byte("not a mach-o"), "matomezu"); err == nil {
		t.Fatal("signed something that is not a Mach-O file")
	}
	if _, err := Resign(buildDarwin(t, "amd64"), "matomezu"); err == nil {
		t.Fatal("signed an amd64 file that has no signature")
	}
}
