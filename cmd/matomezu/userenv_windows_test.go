package main

import (
	"os"
	"strings"
	"testing"
)

func TestFillUserEnv(t *testing.T) {
	before := os.Environ()
	t.Cleanup(func() {
		os.Clearenv()
		for _, pair := range before {
			if at := strings.Index(pair[1:], "=") + 1; at > 0 { // Windows には = で始まる名前もある
				_ = os.Setenv(pair[:at], pair[at+1:])
			}
		}
	})
	home := os.Getenv("USERPROFILE")
	t.Setenv("USERPROFILE", home)
	t.Setenv("MATOMEZU_HOME", "chosen")
	t.Setenv("TEMP", "kept")
	_ = os.Unsetenv("USERPROFILE")
	fillUserEnv()
	if got := os.Getenv("USERPROFILE"); got == "" {
		t.Error("the home folder is still unknown")
	}
	for name, want := range map[string]string{"MATOMEZU_HOME": "chosen", "TEMP": "kept"} {
		if got := os.Getenv(name); got != want {
			t.Errorf("%s: %q, want %q", name, got, want)
		}
	}
}
