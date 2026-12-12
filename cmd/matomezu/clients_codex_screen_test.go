package main

import (
	"os"
	"path/filepath"
	"testing"

	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	"github.com/umaxyon/matomezu/internal/ptyrun"
)

// Codex 0.177.3 の本物の出力（120×36 の疑似端末で、キーを順に送って録った物）を画面の写しに書き、
// 空の CLIプロンプトが出ていてほかの画面が開いていないかを、その場面ごとに読む
func TestCodexPromptShown(t *testing.T) {
	type step struct {
		name  string
		end   int // 録った出力のうち、この場面までのバイト数
		shown bool
	}
	cases := []struct {
		file  string
		steps []step
	}{
		{"vim.bin", []step{
			{"started", 7610, true},
			{"typed hello", 7742, false},
			{"erased it", 8267, true},
			{"typed /theme", 8556, false},
			{"the /theme screen", 11822, false},
			{"closed it with esc", 13016, true},
			{"typed /vim", 13303, false},
			{"vim mode, normal", 13589, true},
			{"j moves nothing", 13675, true},
			{"p puts nothing", 13761, true},
			{"backspace moves nothing", 13847, true},
			{"dd deletes nothing", 14138, true},
			{"i to insert", 14289, true},
			{"typed abc", 14482, false},
			{"esc back to normal", 14633, false},
			{"u undoes abc", 14863, true},
		}},
		// ターンの中で /model の画面を開き、ターンが終わっても開いたまま
		{"model-during-turn.bin", []step{
			{"started", 7904, true},
			{"typed a prompt", 8107, false},
			{"the turn runs", 16069, false},
			{"the /model screen stays open", 34687, false},
		}},
		// 端末の画面を切り替えない形（--no-alt-screen）でも同じ
		{"no-alt-screen.bin", []step{
			{"started", 5928, true},
			{"typed x", 6056, false},
			{"erased it", 6243, true},
			{"typed /theme", 7423, false},
			{"the /theme screen", 11181, false},
			{"closed it with esc", 12286, true},
		}},
	}
	for _, c := range cases {
		b, err := os.ReadFile(filepath.Join("testdata", "codex", c.file))
		if err != nil {
			t.Fatal(err)
		}
		for _, s := range c.steps {
			if got := codexprogram.PromptShown(ptyrun.ScreenRowsForTest(b[:s.end], 120, 36)); got != s.shown {
				t.Errorf("%s %s: %v, want %v", c.file, s.name, got, s.shown)
			}
		}
	}
}
