package program

import (
	"testing"
)

// mod の watch が起こすのは Claude Desktop の会話だけ（-p・SDK・ターミナルは起こさない）
func TestModWakesOnlyDesktop(t *testing.T) {
	if !ModWakes("claude-desktop") || !ModWakes("claude-desktop-3p") || ModWakes("cli") || ModWakes("sdk-ts") || ModWakes("") {
		t.Error("only claude-desktop and claude-desktop-3p")
	}
}

// AI の UI は、端末（cli）と Desktop の Code タブ（claude-desktop・claude-desktop-3p）だけを名乗り、ほかは空
func TestAiUi(t *testing.T) {
	for entrypoint, want := range map[string]string{"cli": "terminal", "claude-desktop": "desktop", "claude-desktop-3p": "desktop", "sdk-ts": "", "": ""} {
		if got := AiUi(entrypoint); got != want {
			t.Errorf("AiUi(%q) = %q, want %q", entrypoint, got, want)
		}
	}
}
