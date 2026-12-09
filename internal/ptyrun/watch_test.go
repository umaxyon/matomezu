package ptyrun

import "testing"

// 待つ文は、端末の制御の列を除いて、出力のかたまりの切れ目をまたいで見つける。見始める前の出力・止めたあとの出力は数えない
func TestTextWatch(t *testing.T) {
	const want = "is disabled while a task is in progress"
	for _, c := range []struct {
		name   string
		before []string // Watch の前に読む出力
		chunks []string
		seen   bool
	}{
		{"plain", nil, []string{"■ '/clear' is disabled while a task is in progress."}, true},
		{"split", nil, []string{"■ '/clear' is disab", "led while a task is in pro", "gress."}, true},
		{"csi inside", nil, []string{"is \x1b[1;31mdisabled\x1b[0m while a task is in progress"}, true},
		{"csi split", nil, []string{"is disabled \x1b[3", "8;5;1mwhile a task is in progress"}, true},
		{"osc", nil, []string{"is disabled\x1b]0;title is in progress\x07 while a task is in progress"}, true},
		{"osc st split", nil, []string{"\x1b]9;x\x1b", "\\is disabled while a task is in progress"}, true},
		{"charset", nil, []string{"is disabled \x1b(Bwhile a task is in progress"}, true},
		{"before watch", []string{want}, nil, false},
		{"escape left open before watch", []string{"\x1b["}, []string{"Ais disabled while a task is in progress"}, true},
		{"spaces skipped by cursor forward", nil, []string{"is\x1b[1Cdisabled\x1b[Cwhile\x1b[1Ca\x1b[1Ctask\x1b[1Cis\x1b[1Cin\x1b[1Cprogress"}, true},
		{"spaces skipped by cursor position", nil, []string{"\x1b[5;3His\x1b[5;6Hdisabled\x1b[5;15Hwhile a task is in progress"}, true},
		{"other text", nil, []string{"Your conversation was refreshed"}, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			var w textWatch
			for _, b := range c.before {
				w.Write([]byte(b))
			}
			w.Watch(want)
			for _, b := range c.chunks {
				w.Write([]byte(b))
			}
			if got := w.Stop(); got != c.seen {
				t.Errorf("seen %v, want %v", got, c.seen)
			}
			w.Write([]byte(want))
			if w.Stop() {
				t.Error("seen after stop")
			}
		})
	}
}
