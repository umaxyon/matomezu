package server

// 期限と利用者トリガートーク: 種類の期限（expiresAt）が過ぎたアノテーションを、時間で消す（Expire。窓で利用者が直している物は消さない）。
// 利用者トリガートークがあったら（AI のフックが POST /api/ai/talked で知らせる）、利用者トリガートークのときに行うアクション（runsWhenUserTalks）を、
// アノテーションのあるページとレコードごとに利用者として行う（Talked。伝言なら、読まれた伝言の期限が数え始まる）

import (
	"encoding/json"
	"maps"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// ExpireEvery は、期限の過ぎたアノテーションを消しに見る間隔
const ExpireEvery = time.Minute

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

// Expire は、時点 now で期限の過ぎたアノテーションを消して知らせる（読めない物のフォルダの中のページ・ブック・バインダのアノテーションも）
func (h *Hub) Expire(now time.Time) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	watched := h.watched()
	at := storage.Stamp(now)
	live := map[string]json.RawMessage{}
	for page, body := range h.annotations {
		kept, changed, err := h.engine.AnnotationsUnexpired(body, h.settings, at, watched[page])
		if err != nil {
			return err
		}
		if changed {
			live[page] = kept
		}
	}
	if err := h.putAnnotationLists(live); err != nil {
		return err
	}
	// レコードとブックのアノテーション（窓で直している物は消さない）
	watchedNotes := h.watchedRecordAnnotations()
	watchedBooks := h.watchedBookAnnotations()
	return h.sweepHeldAnnotations(func(on heldOn, body json.RawMessage) (json.RawMessage, bool, error) {
		if on.Book != "" {
			return h.engine.AnnotationsUnexpired(body, h.settings, at, watchedBooks[on.Book])
		}
		return h.engine.AnnotationsUnexpired(body, h.settings, at, watchedNotes[on.Record.Subject][on.Record.Record])
	})
}

// noWorkroom は、ワークルームに入っていない者のワークルーム（core/actor.ts の NO_WORKROOM と同じ値）
const noWorkroom = "none"

// Talked は、利用者トリガートークのときに行うアクションを、アノテーションのある読めるページと、アノテーションのあるレコードと、アノテーションのある読めるブック・ブックの外のバインダごとに行う（変える物の無いページは、断られるだけで何もしない）。
// workroom は、利用者が話した AI の入っているワークルームの id（入っていなければ noWorkroom）で、アクションに渡す
func (h *Hub) Talked(now time.Time, workroom string) error {
	ids, err := h.engine.TalkActions()
	if err != nil {
		return err
	}
	h.mu.Lock()
	if err := h.forgetToldAIEditTickets(workroom); err != nil {
		h.mu.Unlock()
		return err
	}
	// 読めない物のフォルダの中のページには行わない（エンジンが断るだけ）
	pages := slices.DeleteFunc(slices.Sorted(maps.Keys(h.annotations)), h.inUnreadable)
	books := slices.DeleteFunc(slices.Sorted(maps.Keys(h.bookAnnotations)), h.inUnreadable)
	h.mu.Unlock()
	for _, key := range h.annotatedRecords() {
		for _, id := range ids {
			on := &engine.On{Record: key.Record, Subject: key.Subject}
			if _, err := h.Perform(Perform{Actions: []engine.BulkAction{{Action: id, Args: json.RawMessage("{}"), On: on, Now: storage.Stamp(now), Today: localDate(now)}}, talkedWorkroom: workroom}); err != nil {
				return err
			}
		}
	}
	for _, page := range pages {
		for _, id := range ids {
			if _, err := h.Perform(Perform{Actions: []engine.BulkAction{{Action: id, Args: json.RawMessage("{}"), On: &engine.On{Page: page}, Now: storage.Stamp(now), Today: localDate(now)}}, talkedWorkroom: workroom}); err != nil {
				return err
			}
		}
	}
	for _, book := range books {
		for _, id := range ids {
			if _, err := h.Perform(Perform{Actions: []engine.BulkAction{{Action: id, Args: json.RawMessage("{}"), On: &engine.On{Book: book}, Now: storage.Stamp(now), Today: localDate(now)}}, talkedWorkroom: workroom}); err != nil {
				return err
			}
		}
	}
	return nil
}
