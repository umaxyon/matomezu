package server

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
)

// 一番上の会話は親を何段でもたどった先。聞けた答えは覚え、聞けなければ会話のままで、次に聞き直す
func TestRoot(t *testing.T) {
	t.Parallel()
	parents := map[string]string{"top": "", "child": "top", "grandchild": "child", "orphan": "gone", "loop": "loop"}
	asked := 0
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/session/{id}", func(w http.ResponseWriter, r *http.Request) {
		asked++
		id := r.PathValue("id")
		parent, ok := parents[id]
		if _, p, _ := r.BasicAuth(); p != "pw" || !ok {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		more := ""
		if parent != "" {
			more = `,"parentID":"` + parent + `"`
		}
		_, _ = w.Write([]byte(`{"data":{"id":"` + id + `"` + more + `}}`))
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()
	r := NewRoots(writeService(t, t.TempDir(), srv.URL, "pw"))
	for session, want := range map[string]string{"": "", "top": "top", "child": "top", "grandchild": "top", "orphan": "orphan", "loop": "loop"} {
		if got := r.Root(session); got != want {
			t.Errorf("root of %q = %q, want %q", session, got, want)
		}
	}
	before := asked
	if got := r.Root("grandchild"); got != "top" || asked != before {
		t.Errorf("root = %q, asked %d times again", got, asked-before)
	}
	parents["gone"] = "top"
	if got := r.Root("orphan"); got != "top" {
		t.Errorf("root asked again = %q", got)
	}
	if got := NewRoots(filepath.Join(t.TempDir(), "service.json")).Root("child"); got != "child" {
		t.Errorf("root without a server = %q", got)
	}
}
