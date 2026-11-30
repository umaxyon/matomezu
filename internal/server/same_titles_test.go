package server

import (
	"regexp"
	"strings"
	"testing"
)

// AI がブックの名前を、同じフォルダの中の別のブックと同じ名前に変えようとすると、断りの種類 title-taken で断られる
func TestTheAICannotRenameABookOntoATakenTitle(t *testing.T) {
	t.Parallel()
	s, _ := newServerOn(t, Options{}, libraryStore(t, true))
	header := joinedAI(t, s)
	perform := func(body string) string {
		_, got := send(t, "POST", s.URL+"/api/ai/perform", body, header)
		return got
	}
	if got := perform(`{"action":"@matomezu/base:book-create","args":{"title":"N"}}`); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("book-create = %s", got)
	}
	if got := perform(`{"action":"@matomezu/base:book-create","args":{"title":"N"}}`); !strings.Contains(got, "title-taken") {
		t.Fatalf("book-create on a taken title = %s", got)
	}
	made := perform(`{"action":"@matomezu/base:book-create","args":{"title":"M"}}`)
	found := regexp.MustCompile(`"book":"([^"]+)"`).FindStringSubmatch(made)
	if found == nil {
		t.Fatalf("book-create = %s", made)
	}
	id := found[1]
	if got := perform(`{"action":"@matomezu/base:book-update","args":{"title":"N"},"on":{"book":"` + id + `"}}`); !strings.Contains(got, "title-taken") {
		t.Fatalf("book-update on a taken title = %s", got)
	}
}

// 名前が当たった相手がシステムフォルダなら、AI への断りに、その印（systemFolder）が添わる
func TestATitleTakenByASystemFolderNamesItsMark(t *testing.T) {
	t.Parallel()
	s, _ := newServerOn(t, Options{}, libraryStore(t, true))
	header := joinedAI(t, s)
	_, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:book-create","args":{"title":"Documents","into":"library-home"}}`, header)
	if !strings.Contains(got, `"kind":"title-taken"`) || !strings.Contains(got, `"systemFolder":"@matomezu/base:documents"`) {
		t.Fatalf("book-create on the title of Documents = %s", got)
	}
}

// 隣のブックがページを持っていても、AI はそのブックの名前に変えられない（常駐は隣のブックを、名前を見るためだけの行で中のページごと渡す）
func TestTheAICannotRenameABookOntoTheTitleOfABookWithPages(t *testing.T) {
	t.Parallel()
	s, _ := newServerOn(t, Options{}, libraryStore(t, true))
	header := joinedAI(t, s)
	perform := func(body string) string {
		_, got := send(t, "POST", s.URL+"/api/ai/perform", body, header)
		return got
	}
	made := regexp.MustCompile(`"book":"([^"]+)"`)
	n := made.FindStringSubmatch(perform(`{"action":"@matomezu/base:book-create","args":{"title":"N"}}`))
	if n == nil {
		t.Fatal("book-create N")
	}
	if got := perform(`{"action":"@matomezu/base:page-add","args":{"type":"@matomezu/drawing:drawing","title":"p"},"on":{"book":"` + n[1] + `"}}`); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("page-add = %s", got)
	}
	m := made.FindStringSubmatch(perform(`{"action":"@matomezu/base:book-create","args":{"title":"M"}}`))
	if m == nil {
		t.Fatal("book-create M")
	}
	if got := perform(`{"action":"@matomezu/base:book-update","args":{"title":"N"},"on":{"book":"` + m[1] + `"}}`); !strings.Contains(got, "title-taken") {
		t.Fatalf("book-update onto the title of a book with pages = %s", got)
	}
}
