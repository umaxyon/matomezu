package plugin

import (
	"os"
	"path/filepath"
	"testing"
)

// swapPlace は、入れ替えの試しの plugins フォルダ。中身は matomezu.json の版で見分ける
type swapPlace struct {
	t    *testing.T
	root string
	id   string
}

func (p swapPlace) dir() string { return filepath.Join(p.root, filepath.FromSlash(p.id)) }

func (p swapPlace) write(dir, version string) {
	p.t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		p.t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, ManifestFile), []byte(`{"id":"`+p.id+`","version":"`+version+`"}`), 0o644); err != nil {
		p.t.Fatal(err)
	}
}

// swap は、版 version の物に入れ替え、終わりにも取りやめにもしない
func (p swapPlace) swap(version string) (tmp string, putBack, done func()) {
	p.t.Helper()
	src := p.t.TempDir()
	p.write(src, version)
	tmp, err := takeIn(p.root, src)
	if err != nil {
		p.t.Fatal(err)
	}
	putBack, done, err = swapIn(p.root, tmp, p.id, Origin{Kind: OriginPath, Path: src})
	if err != nil {
		p.t.Fatal(err)
	}
	return tmp, putBack, done
}

// restored は、立つときの片付けをして、入っている物が版 version（空なら入っていない）で、作業用のフォルダが残っていないことを確かめる
func (p swapPlace) restored(version string) {
	p.t.Helper()
	if err := RestoreUnfinished(p.root); err != nil {
		p.t.Fatal(err)
	}
	b, err := os.ReadFile(filepath.Join(p.dir(), ManifestFile))
	if version == "" {
		if !os.IsNotExist(err) {
			p.t.Fatalf("still installed: %s, %v", b, err)
		}
	} else if want := `{"id":"` + p.id + `","version":"` + version + `"}`; err != nil || string(b) != want {
		p.t.Fatalf("installed = %s, %v, not %s", b, err, want)
	}
	if left, err := workFolders(p.root); err != nil || len(left) != 0 {
		p.t.Fatalf("work folders are left: %v, %v", left, err)
	}
}

// 入れ替えと取り外しのどの段で落ちても、次に立つときに、終わっていない物は前の物に戻り、終わった物はそのままになる
func TestRestoreUnfinished(t *testing.T) {
	t.Parallel()
	must := func(t *testing.T, err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	for name, crash := range map[string]func(t *testing.T, p swapPlace) (want string){
		"copied only": func(t *testing.T, p swapPlace) string {
			p.write(p.dir(), "1")
			src := t.TempDir()
			p.write(src, "2")
			_, err := takeIn(p.root, src)
			must(t, err)
			return "1"
		},
		"before the prior one is moved": func(t *testing.T, p swapPlace) string {
			p.write(p.dir(), "1")
			tmp, _, _ := p.swap("2")
			must(t, os.Rename(p.dir(), filepath.Join(tmp, swapNew)))
			must(t, os.Rename(filepath.Join(tmp, swapPrior), p.dir()))
			return "1"
		},
		"between the two moves": func(t *testing.T, p swapPlace) string {
			p.write(p.dir(), "1")
			tmp, _, _ := p.swap("2")
			must(t, os.Rename(p.dir(), filepath.Join(tmp, swapNew)))
			return "1"
		},
		"replaced, not finished": func(_ *testing.T, p swapPlace) string {
			p.write(p.dir(), "1")
			p.swap("2")
			return "1"
		},
		"while putting back": func(t *testing.T, p swapPlace) string {
			p.write(p.dir(), "1")
			tmp, _, _ := p.swap("2")
			must(t, os.Rename(p.dir(), filepath.Join(tmp, swapUndone)))
			return "1"
		},
		"put back, not cleaned": func(t *testing.T, p swapPlace) string {
			p.write(p.dir(), "1")
			tmp, _, _ := p.swap("2")
			must(t, os.Rename(p.dir(), filepath.Join(tmp, swapUndone)))
			must(t, os.Rename(filepath.Join(tmp, swapPrior), p.dir()))
			return "1"
		},
		"finished, not cleaned": func(t *testing.T, p swapPlace) string {
			p.write(p.dir(), "1")
			tmp, _, _ := p.swap("2")
			must(t, os.Remove(filepath.Join(tmp, swapRecordFile)))
			return "2"
		},
		"first install, not placed": func(t *testing.T, p swapPlace) string {
			tmp, _, _ := p.swap("1")
			must(t, os.Rename(p.dir(), filepath.Join(tmp, swapNew)))
			return ""
		},
		"first install, not finished": func(_ *testing.T, p swapPlace) string {
			p.swap("1")
			return ""
		},
		"taken out, not finished": func(t *testing.T, p swapPlace) string {
			p.write(p.dir(), "1")
			_, _, err := TakeOut(p.root, p.id)
			must(t, err)
			return "1"
		},
		"taken out and finished, not cleaned": func(t *testing.T, p swapPlace) string {
			p.write(p.dir(), "1")
			_, _, err := TakeOut(p.root, p.id)
			must(t, err)
			left, err := workFolders(p.root)
			must(t, err)
			must(t, os.Remove(filepath.Join(left[0], swapRecordFile)))
			return ""
		},
		"left by a version without the record": func(t *testing.T, p swapPlace) string {
			p.write(filepath.Join(filepath.Dir(p.dir()), ".uninstall-1", swapUnrecorded), "1")
			return "1"
		},
		"left by a version without the record, installed again": func(t *testing.T, p swapPlace) string {
			p.write(filepath.Join(p.root, ".install-1", swapUnrecorded), "1")
			p.write(p.dir(), "2")
			return "2"
		},
	} {
		for _, id := range []string{"x", "@me/x"} {
			t.Run(name+" "+id, func(t *testing.T) {
				p := swapPlace{t, filepath.Join(t.TempDir(), "plugins"), id}
				if err := os.MkdirAll(p.root, 0o755); err != nil {
					t.Fatal(err)
				}
				want := crash(t, p)
				p.restored(want)
				p.restored(want) // もう一度立っても変わらない
			})
		}
	}
}

// plugins フォルダが無ければ何もしない。前の物の id が分からない物は、消さずに残して知らせる
func TestRestoreUnfinishedKeepsWhatItCannotPlace(t *testing.T) {
	t.Parallel()
	root := filepath.Join(t.TempDir(), "plugins")
	if err := RestoreUnfinished(root); err != nil {
		t.Fatal(err)
	}
	old := filepath.Join(root, ".uninstall-1", swapUnrecorded)
	if err := os.MkdirAll(old, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := RestoreUnfinished(root); err == nil {
		t.Fatal("said nothing about a folder it could not put back")
	}
	if !exists(old) {
		t.Fatal("removed a plugin it could not put back")
	}
}
