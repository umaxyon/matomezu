package main

import (
	"errors"
	"testing"
)

func TestPluginAccess(t *testing.T) {
	files := func(usable bool) *pluginFiles {
		return &pluginFiles{title: "App", usable: func() bool { return usable }, missing: "open it once"}
	}
	for _, c := range []struct {
		name     string
		command  bool
		files    *pluginFiles
		byFiles  bool
		wantFail string
	}{
		{name: "the command", command: true, files: files(true)},
		{name: "only the app", files: files(true), byFiles: true},
		{name: "neither", files: files(false), wantFail: "open it once"},
		{name: "a program without files", wantFail: "not on PATH"},
	} {
		t.Run(c.name, func(t *testing.T) {
			p := aiPlugin{program: "prog", files: c.files}
			a, err := p.access(func(string) (string, error) {
				if c.command {
					return "/bin/prog", nil
				}
				return "", errors.New("not on PATH")
			})
			if c.wantFail != "" {
				if err == nil || err.Error() != c.wantFail {
					t.Fatalf("got %v", err)
				}
				return
			}
			if err != nil || (a.files != nil) != c.byFiles || (a.executable != "") == c.byFiles {
				t.Fatalf("got %+v %v", a, err)
			}
		})
	}
}
