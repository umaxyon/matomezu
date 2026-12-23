package agentio

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestHeldText(t *testing.T) {
	dir := t.TempDir()
	if got := TakeText(dir, "a"); got != "" {
		t.Errorf("nothing held: %q", got)
	}
	HoldText(dir, "a", "one")
	HoldText(dir, "a", " ")
	HoldText(dir, "a", "two")
	HoldText(dir, "b", "other")
	if got := TakeText(dir, "a"); got != "one\ntwo" {
		t.Errorf("held: %q", got)
	}
	if got := TakeText(dir, "a"); got != "" {
		t.Errorf("taken twice: %q", got)
	}
	if got := TakeText(dir, "b"); got != "other" {
		t.Errorf("another conversation: %q", got)
	}
}

func TestCutText(t *testing.T) {
	for _, c := range []struct{ text, head, rest string }{
		{"short", "short", ""},
		{"12345678\nabcdef", "12345678", "abcdef"},
		{strings.Repeat("あ", 12), strings.Repeat("あ", 10), "ああ"},
	} {
		if head, rest := CutText(c.text, 10); head != c.head || rest != c.rest {
			t.Errorf("%q: %q, %q", c.text, head, rest)
		}
	}
}

func TestDropHeldTexts(t *testing.T) {
	dir := t.TempDir()
	HoldText(dir, "old", "a")
	HoldText(dir, "new", "b")
	before := time.Now().Add(-2 * time.Hour)
	if err := os.Chtimes(filepath.Join(dir, "old"), before, before); err != nil {
		t.Fatal(err)
	}
	DropHeldTexts(dir, time.Hour)
	if old, kept := TakeText(dir, "old"), TakeText(dir, "new"); old != "" || kept != "b" {
		t.Errorf("old %q, new %q", old, kept)
	}
}
