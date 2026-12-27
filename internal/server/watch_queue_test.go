package server

import (
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

func TestApplyWakeResult(t *testing.T) {
	t.Parallel()
	now := time.Unix(1000, 0)
	lent := wakeItem{seq: 1, lentTo: 7}
	with := wakeItem{seq: 2, lentTo: 7, lentWith: 1}
	held := wakeItem{seq: 2, heldBy: 7, lentWith: 1}
	other := wakeItem{seq: 3, lentTo: 8}
	replied := wakeItem{seq: 4, replied: now.Add(-time.Second)}
	waiting := wakeItem{seq: 5, unread: true}
	for _, tc := range []struct {
		name   string
		result string
		queue  []wakeItem
		want   []wakeItem // nil は該当なし
	}{
		{
			name: "another line", result: aiwire.WakeWoken,
			queue: []wakeItem{{seq: 1, lentTo: 8}, waiting},
		},
		{
			name: "another sequence", result: aiwire.WakeDelivered,
			queue: []wakeItem{{seq: 2, lentTo: 7}},
		},
		{
			name: "delivered together", result: aiwire.WakeDelivered,
			queue: []wakeItem{lent, with}, want: []wakeItem{},
		},
		{
			name: "head already removed", result: aiwire.WakeDelivered,
			queue: []wakeItem{other, with, waiting}, want: []wakeItem{other, waiting},
		},
		{
			name: "pointer keeps body", result: aiwire.WakeDelivered,
			queue: []wakeItem{{seq: 1, lentTo: 7, lentPointer: true, body: "text"}},
			want:  []wakeItem{{seq: 1, pointed: true, lentPointer: true, body: "text"}},
		},
		{
			name: "hold keeps group", result: aiwire.WakeHeld,
			queue: []wakeItem{lent, with}, want: []wakeItem{{seq: 1, heldBy: 7}, held},
		},
		{
			name: "held ignores delivery", result: aiwire.WakeDelivered,
			queue: []wakeItem{held},
		},
		{
			name: "held ignores failure on another line", result: aiwire.WakeFailed,
			queue: []wakeItem{{seq: 1, heldBy: 8}},
		},
		{
			name: "held retries after failure", result: aiwire.WakeFailed,
			queue: []wakeItem{held}, want: []wakeItem{{seq: 2, notBefore: now.Add(wakeRetry)}},
		},
		{
			name: "absent", result: aiwire.WakeAbsent,
			queue: []wakeItem{lent, waiting}, want: []wakeItem{{seq: 1, replyOnly: true}, waiting},
		},
		{
			name: "woken includes waiting but skips lent and replied", result: aiwire.WakeWoken,
			queue: []wakeItem{lent, other, replied, waiting},
			want:  []wakeItem{{seq: 1, replyOnly: true, wokenAt: now}, other, replied, {seq: 5, replyOnly: true, wokenAt: now}},
		},
		{
			name: "unknown retries", result: "unknown",
			queue: []wakeItem{lent}, want: []wakeItem{{seq: 1, notBefore: now.Add(wakeRetry)}},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			before := slices.Clone(tc.queue)
			got, matched := applyWakeResult(tc.queue, 7, 1, tc.result, now)
			if !reflect.DeepEqual(tc.queue, before) {
				t.Fatal("input queue changed")
			}
			want := tc.want
			if want == nil {
				want = before
			}
			if matched != (tc.want != nil) || !reflect.DeepEqual(got, want) {
				t.Fatalf("got (%+v, %t), want (%+v, %t)", got, matched, want, tc.want != nil)
			}
		})
	}
}
