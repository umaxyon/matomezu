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
	watched := h.watched()
	at := storage.Stamp(now)
	live := map[string]json.RawMessage{}
	for page, body := range h.annotations {
		kept, changed, err := h.unexpired(body, at, watched[page])
		if err != nil {
			continue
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
			kept, changed, err := h.unexpired(body, at, watchedBooks[on.Book])
			return kept, changed && err == nil, nil
		}
		kept, changed, err := h.unexpired(body, at, watchedNotes[on.Record.Subject][on.Record.Record])
		return kept, changed && err == nil, nil
	})
}

// unexpired は、アノテーションの並び body から期限の過ぎた物を除いた物（engine.AnnotationsUnexpired）。
// 失敗したらログに書く（その並びだけを次の回に回し、ほかの並びは続ける）
func (h *Hub) unexpired(body json.RawMessage, at string, kept []string) (json.RawMessage, bool, error) {
	out, changed, err := h.engine.AnnotationsUnexpired(body, h.settings, at, kept)
	if err != nil {
		fmt.Fprintf(os.Stderr, "%s could not tell which annotations expired: %v\n", stamp(), err)
	}
	return out, changed, err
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
