package server

// 期限と利用者トリガートーク: 種類の期限（expiresAt）が過ぎたアノテーションを、時間で消す（Expire。窓で利用者が直している物は消さない）。
// 利用者トリガートークがあったら（AI のフックが POST /api/ai/talked で知らせる）、利用者トリガートークのときに行うアクション（runsWhenUserTalks）を、
// アノテーションのあるページとレコードごとに利用者として行う（Talked。伝言なら、読まれた伝言の期限が数え始まる）

import (
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// ExpireEvery は、期限の過ぎたアノテーションを消しに見る間隔
const ExpireEvery = time.Minute

// Expire は、時点 now で期限の過ぎたアノテーションを消して知らせる（読めない物のフォルダの中のページ・ブック・バインダのアノテーションも）
func (h *Hub) Expire(now time.Time) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	resting, all := h.clockResting(clockExpiry, now)
	if all {
		return nil
	}
	watched := h.watched()
	at := storage.Stamp(now)
	stopped := false // 時間切れになったら、この回の残りの並びは計算しない（次の回に、終わらない物を休ませて続ける）
	failed := false
	unexpired := func(body json.RawMessage, kept []string) (json.RawMessage, bool) {
		if stopped {
			return body, false
		}
		out, changed, err := h.engine.AnnotationsUnexpired(body, h.settings, at, kept, resting)
		if err != nil {
			// その並びだけを次の回に回し、時間切れでなければ、ほかの並びは続ける
			fmt.Fprintf(os.Stderr, "%s could not tell which annotations expired: %v\n", stamp(), err)
			failed, stopped = true, h.clockStopped(clockExpiry, err, now)
		}
		return out, changed && err == nil
	}
	live := map[string]json.RawMessage{}
	for page, body := range h.annotations {
		if kept, changed := unexpired(body, watched[page]); changed {
			live[page] = kept
		}
	}
	if err := h.putAnnotationLists(live); err != nil {
		return err
	}
	// レコードとブックのアノテーション（窓で直している物は消さない）
	watchedNotes := h.watchedRecordAnnotations()
	watchedBooks := h.watchedBookAnnotations()
	err := h.sweepHeldAnnotations(func(on heldOn, body json.RawMessage) (json.RawMessage, bool, error) {
		watching := watchedNotes[on.Record.Subject][on.Record.Record]
		if on.Book != "" {
			watching = watchedBooks[on.Book]
		}
		kept, changed := unexpired(body, watching)
		return kept, changed, nil
	})
	if !failed && err == nil {
		h.clockEnded(clockExpiry, now)
	}
	return err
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
