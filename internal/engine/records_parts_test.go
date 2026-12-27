package engine

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
)

// レコードは id の順に分け、どのレコードも 1 度だけ渡す。error を返せば、そこでやめる
func TestRecordsInPartsGivesEveryRecordOnce(t *testing.T) {
	t.Parallel()
	body := json.RawMessage(`"` + strings.Repeat("x", partBytes/2) + `"`)
	records := map[string]json.RawMessage{"a": body, "b": body, "c": body}
	var got []string
	parts := 0
	err := recordsInParts(records, func(part map[string]json.RawMessage) error {
		parts++
		for id := range part {
			got = append(got, id)
		}
		return nil
	})
	if err != nil || parts != 3 || !slices.Equal(got, []string{"a", "b", "c"}) {
		t.Fatalf("%d parts, %v, %v", parts, got, err)
	}
	parts = 0
	stop := fmt.Errorf("stop")
	if err := recordsInParts(records, func(map[string]json.RawMessage) error { parts++; return stop }); err != stop || parts != 1 {
		t.Fatalf("%d parts, %v; want to stop at the first", parts, err)
	}
}

// 分けて渡したレコードの warning は、どの組の物も答えに入る
func TestMatchRecordVersionsAnswersForEveryPart(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	filler := strings.Repeat("x", partBytes/2)
	var rows []OtherVersionRow
	for i := range 3 {
		rows = append(rows, OtherVersionRow{Subject: "@matomezu/base:mail", ID: fmt.Sprintf("m%d", i), Record: json.RawMessage(`{"title":"` + filler + `"}`), DefVersion: 9999})
	}
	got, err := e.MatchRecordVersions(rows)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Warnings) != 3 || len(got.Migrated) != 0 {
		t.Fatalf("%d warnings, %d migrated: %v", len(got.Warnings), len(got.Migrated), got.Warnings)
	}
}

// 移し替えた数は、プラグインごとに足し、多い順（同じ数なら id の順）に並べる
func TestMigratedCountsAddUpByPlugin(t *testing.T) {
	t.Parallel()
	got := AddMigrated([]Migrated{{Plugin: "c", Pages: 1}, {Plugin: "a", Pages: 1}, {Plugin: "b", Pages: 1}}, []Migrated{{Plugin: "b", Pages: 4}, {Plugin: "d", Records: 9}})
	sortMigrated(got)
	if want := []Migrated{{Plugin: "d", Records: 9}, {Plugin: "b", Pages: 5}, {Plugin: "a", Pages: 1}, {Plugin: "c", Pages: 1}}; !slices.Equal(got, want) {
		t.Fatalf("counts = %v, want %v", got, want)
	}
}
