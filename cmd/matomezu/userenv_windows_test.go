package main

import (
	"os"
	"testing"
)

func TestFillUserEnv(t *testing.T) {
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
