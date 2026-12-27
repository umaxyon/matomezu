package server

// 時計: 今の時刻と日付の書き方と、時計が後ろへ戻っても時点を戻さない決まり

import (
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// stamp は今の時刻（置き場所と同じ、桁の決まった形。文字のまま比べられる）
func stamp() string { return storage.Stamp(time.Now()) }

// localDate は、アクションの日付と同じ書き方の、時点 t の利用者（この OS の時間帯）の暦の日付（YYYY-MM-DD）
func localDate(t time.Time) string { return t.In(time.Local).Format("2006-01-02") }

// laterThan は、前に決めた時点 last のあとに、時計で now と読んだときの時点: now が last より後なら now、後でなければ last の 1ms 後（時点はミリ秒まで残すので、
// ミリ秒で比べる）。マシンの時計は合わせ直しで後ろへ戻ることがあるので、続けて決める時点が、前の時点より前や同じにならないようにする
func laterThan(last, now time.Time) time.Time {
	now = now.Truncate(time.Millisecond)
	if now.After(last) {
		return now
	}
	return last.Add(time.Millisecond)
}

// calledAt は、参加者が前に呼ばれた時刻 before（記録の書き方。無ければ空）のあとに、時計で now と読んだときの、最後に呼ばれた時刻（記録の書き方）。
// マシンの時計は合わせ直しで後ろへ戻ることがあるので、before より前には戻さない
func calledAt(before string, now time.Time) string {
	if last, err := time.Parse(time.RFC3339Nano, before); err == nil && now.Before(last) {
		return before
	}
	return storage.Stamp(now)
}

// stamped は、時点の無いアクションに、時点 now とその日付を同じ時点から入れた写し（時点のあるアクションは、そのまま）
func stamped(actions []engine.BulkAction, now time.Time) []engine.BulkAction {
	out := slices.Clone(actions)
	for i := range out {
		if out[i].Now == "" {
			out[i].Now, out[i].Today = storage.Stamp(now), localDate(now)
		}
	}
	return out
}
