package storage

import (
	"database/sql"
	"encoding/json"
	"sort"
)

const (
	storyKind     = "@matomezu/taskboard:story"
	storyMapWidth = 12 // ストーリーの地図の格子の列の数（web/src/plugins/taskboard/story/story-map.ts の STORY_MAP_COLUMNS と同じ）
)

// addStoryMapPlaces は、ストーリーに、ストーリーの地図の上の位置（pos。格子の目 {x, y}）とストーリーの矢印（links。先のストーリーの id の並び）を足す。
// 位置の無いストーリーは、プロジェクトごとに番号の順に、位置を持つストーリーの目を避けて、左上から行の順に空いた目へ置く（story-add が空いた目を選ぶのと同じ決め方）。
// links の無いストーリーには空の並びを足す。もう値のある物は変えない。種類の表と、伝えられる前の records の行の両方を書き換える
func addStoryMapPlaces(tx *sql.Tx) error {
	type story struct {
		id      string
		project string
		number  int
		placed  bool
	}
	var stories []story
	taken := map[string]map[[2]int]bool{} // プロジェクトの id → 使っている目
	if err := rewriteBodies(tx, storyKind, func(body map[string]json.RawMessage) bool {
		var s story
		_ = json.Unmarshal(body["id"], &s.id)
		_ = json.Unmarshal(body["project"], &s.project)
		_ = json.Unmarshal(body["number"], &s.number)
		var pos struct{ X, Y int }
		if raw, ok := body["pos"]; ok && json.Unmarshal(raw, &pos) == nil {
			s.placed = true
			if taken[s.project] == nil {
				taken[s.project] = map[[2]int]bool{}
			}
			taken[s.project][[2]int{pos.X, pos.Y}] = true
		}
		stories = append(stories, s)
		return false
	}); err != nil {
		return err
	}
	sort.SliceStable(stories, func(i, j int) bool { return stories[i].number < stories[j].number })
	places := map[string]json.RawMessage{} // ストーリーの id → 振った位置
	for _, s := range stories {
		if s.placed {
			continue
		}
		if taken[s.project] == nil {
			taken[s.project] = map[[2]int]bool{}
		}
		for i := 0; ; i++ {
			cell := [2]int{i % storyMapWidth, i / storyMapWidth}
			if taken[s.project][cell] {
				continue
			}
			taken[s.project][cell] = true
			raw, err := json.Marshal(map[string]int{"x": cell[0], "y": cell[1]})
			if err != nil {
				return err
			}
			places[s.id] = raw
			break
		}
	}
	return rewriteBodies(tx, storyKind, func(body map[string]json.RawMessage) bool {
		changed := false
		var id string
		_ = json.Unmarshal(body["id"], &id)
		if _, ok := body["pos"]; !ok {
			if raw, ok := places[id]; ok {
				body["pos"] = raw
				changed = true
			}
		}
		if _, ok := body["links"]; !ok {
			body["links"] = json.RawMessage(`[]`)
			changed = true
		}
		return changed
	})
}
