package main

import (
	"testing"

	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// AI ごとの部品が渡した結果（clients/agentio）は、常駐に返す知らせの結果（aiwire の Wake…）と同じ値。
// コンテキストの量の形は aiwire.ContextUse(u) の型の変換で、コンパイラが同じ形を見張る
func TestAgentioResultsMatchAiwire(t *testing.T) {
	t.Parallel()
	for got, want := range map[agentio.Result]string{
		agentio.Delivered: aiwire.WakeDelivered,
		agentio.Absent:    aiwire.WakeAbsent,
		agentio.Failed:    aiwire.WakeFailed,
		agentio.Woken:     aiwire.WakeWoken,
	} {
		if string(got) != want {
			t.Errorf("agentio %q, aiwire %q", got, want)
		}
	}
}
