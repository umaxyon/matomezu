package server

import (
	"path/filepath"
	"strings"
	"testing"
)

// AI が頼みの形を間違えたとき、断りの文が原因を言う: on を取らない書庫のアクションに on を付けた・アクションの id のプラグインの部分を間違えた
func TestTheAIPerformRefusalTellsTheCause(t *testing.T) {
	t.Parallel()
	_, s := hubAt(t, filepath.Join(t.TempDir(), "data.db"))
	header := joinedAI(t, s)
	for _, c := range []struct{ body, want string }{
		{
			`{"action":"@matomezu/base:book-create","args":{"title":"B"},"on":{"page":"p1"}}`,
			`this action takes no on (its target is library): leave on out`,
		},
		{
			`{"action":"@matomezu/base:note-line-update","args":{"line":"x"}}`,
			`corrected: @matomezu/workroom-note:note-line-update (perform takes only the right id)`,
		},
		{
			`{"actions":[{"action":"@matomezu/base:book-create","args":{"title":"B"}},{"action":"@x/y:note-line-update","args":{}}]}`,
			`corrected: @matomezu/workroom-note:note-line-update`,
		},
	} {
		if _, got := send(t, "POST", s.URL+"/api/ai/perform", c.body, header); !strings.Contains(got, c.want) {
			t.Errorf("%s: got %s, want %s", c.body, got, c.want)
		}
	}
}
