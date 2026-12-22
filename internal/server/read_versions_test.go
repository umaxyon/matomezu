package server

import (
	"encoding/json"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/storage"
)

// AI が読んだページの版（versions）を添えて書くと、書いたページの新しい版が返り、それを添えれば読み直さずに続けて書ける。
// 読んだ後にほかの者が変えたページを、読んだ版で書けば page-changed で断られ、何も変わらない
func TestTheAIWritesWithTheVersionsItRead(t *testing.T) {
	t.Parallel()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	s, hub := newServerOn(t, Options{}, store)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	writer := writerAI(t, s.URL)
	rename := func(title string, version int64) string {
		_, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:page-update","args":{"title":"`+title+`"},"on":{"page":"p1"},"versions":{"p1":`+strconv.FormatInt(version, 10)+`}}`, writer)
		return got
	}
	read := hub.PageVersion("p1")
	var done struct {
		OK       bool             `json:"ok"`
		Versions map[string]int64 `json:"versions"`
	}
	got := rename("一", read)
	if json.Unmarshal([]byte(got), &done) != nil || !done.OK || done.Versions["p1"] != read+1 || hub.PageVersion("p1") != read+1 {
		t.Fatalf("rename = %s; want ok with versions p1 %d", got, read+1)
	}
	if got := rename("二", done.Versions["p1"]); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("rename with the answered version = %s", got)
	}
	// 読んだのは 1 つ前の版（その後に書かれた）
	now := hub.PageVersion("p1")
	if got := rename("三", now-1); !strings.HasPrefix(got, `{"ok":false,"reason":"page-changed"`) || !strings.Contains(got, "version "+strconv.FormatInt(now, 10)) {
		t.Fatalf("rename with an old version = %s; want page-changed", got)
	}
	if hub.PageVersion("p1") != now {
		t.Fatalf("version = %d; want it unchanged at %d", hub.PageVersion("p1"), now)
	}
}
