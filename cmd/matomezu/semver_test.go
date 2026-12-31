package main

import (
	"bytes"
	"testing"

	"github.com/umaxyon/matomezu/internal/home"
)

func TestVersionLess(t *testing.T) {
	for _, c := range []struct {
		a, b string
		less bool
	}{
		{"1.2.3", "1.2.4", true},
		{"1.2.4", "1.2.3", false},
		{"1.2.3", "1.2.3", false},
		{"1.9.0", "1.10.0", true},
		{"1.0.0-rc.1", "1.0.0", true},
		{"1.0.0", "1.0.0-rc.1", false},
		{"1.0.0-rc.2", "1.0.0-rc.10", true},
		{"1.0.0-1", "1.0.0-alpha", true},
		{"0.0.0-lab.261121165037", "0.0.0-lab.261121180048", true},
		{"0.0.0-lab.261121180048", "0.0.0-lab.261121165037", false},
		{"1.0.0+build.1", "1.0.0+build.2", false},
		{"1.0.0-alpha.1", "1.0.0-alpha", false},
		{"1.0.0-alpha", "1.0.0-alpha.1", true},
		{"1.0.0-alpha.beta", "1.0.0-beta", true},
		{"dev", "1.0.0", false},
		{"1.0", "1.0.0", true},
	} {
		if got := versionLess(c.a, c.b); got != c.less {
			t.Errorf("versionLess(%q, %q) = %v; want %v", c.a, c.b, got, c.less)
		}
	}
}

func TestOlderServerOnlyForReleasedBuilds(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv("USERPROFILE", t.TempDir())
	was := version
	t.Cleanup(func() { version = was })
	version = "1.1.0"
	for _, c := range []struct {
		running string
		older   bool
	}{{"1.0.0", true}, {"1.1.0", false}, {"1.2.0", false}, {devVersion, false}} {
		if got := olderServer(c.running); got != c.older {
			t.Errorf("olderServer(%q) = %v; want %v", c.running, got, c.older)
		}
	}
	version = devVersion
	if olderServer("1.0.0") {
		t.Error("a development build replaced a server")
	}
}

// 前の版を入れ直しても、新しい版の常駐は動いたまま。start と open は、そろえるコマンドを知らせる
func TestStartTellsWhenTheRunningServerIsNewer(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv("USERPROFILE", t.TempDir())
	was := version
	t.Cleanup(func() { version = was })
	const newer = "The running server is matomezu 1.2.0, newer than this one (1.1.0). Run: matomezu update\n"
	for _, c := range []struct {
		name, here, running string
		counterpart         bool
		want                string
	}{
		{"newer", "1.1.0", "1.2.0", false, newer},
		{"same", "1.1.0", "1.1.0", false, ""},
		{"development server", "1.1.0", devVersion, false, ""},
		{"development build", devVersion, "1.2.0", false, ""},
		{"no version", "1.1.0", "", false, ""},
		{"server of the other OS", "1.1.0", "1.2.0", true, ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			version = c.here
			h := &home.Home{Dir: t.TempDir()}
			vault := h.Dir
			if c.counterpart {
				vault = t.TempDir()
				if err := h.WriteCounterpart(home.Counterpart{OS: home.CounterpartWSL, Distro: "Ubuntu", Vault: vault}); err != nil {
					t.Fatal(err)
				}
			}
			var out bytes.Buffer
			tellResident(&out, h, &home.Server{Version: c.running})
			if want := "vault: " + vault + "\n" + c.want; out.String() != want {
				t.Errorf("told %q; want %q", out.String(), want)
			}
		})
	}
}
