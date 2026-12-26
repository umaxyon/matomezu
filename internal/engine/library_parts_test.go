package engine

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
)

func TestPartsAreNoLargerThanTheLimitUnlessOneItemIs(t *testing.T) {
	t.Parallel()
	const mb = 1 << 20
	sizes := []int{mb, mb, 1, 5 * mb, 1, 2 * mb}
	got := PartsBySize(len(sizes), func(i int) int { return sizes[i] })
	if want := [][2]int{{0, 2}, {2, 3}, {3, 4}, {4, 5}, {5, 6}}; !slices.Equal(got, want) {
		t.Fatalf("parts = %v, want %v", got, want)
	}
	if got := PartsBySize(0, nil); len(got) != 0 {
		t.Fatalf("parts of nothing = %v", got)
	}
}

// 本文を分けて渡しても、どの組の物が指すアセットも答えに入る
func TestAssetsInUseOfManyPagesHasTheAssetsOfEveryPart(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	pages, want := []json.RawMessage{}, []string{}
	filler := strings.Repeat("x", 1<<20)
	for i := range 5 {
		id := fmt.Sprintf("%064x", i+1)
		want = append(want, id)
		pages = append(pages, json.RawMessage(`{"id":"p`+fmt.Sprint(i)+`","kind":"page","type":"@matomezu/image:image","asset":"`+id+`","width":1,"height":1,"title":"`+filler+`","paper":"@matomezu/base:a4","orientation":"landscape"}`))
	}
	got, err := e.AssetsInUse(pages, nil, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	ids := slices.Sorted(slices.Values(got.IDs))
	if !slices.Equal(ids, want) {
		t.Fatalf("ids = %v, want %v", ids, want)
	}
}
