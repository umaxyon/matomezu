package server

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/storage"
)

// 知らせが貯まりきって切った窓は、その窓が知らせた warning も一覧から消える
func TestAWindowCutForAFullBufferTakesItsWarnings(t *testing.T) {
	t.Parallel()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	eng := testEngine(t)
	h, err := NewHub(store, eng)
	if err != nil {
		t.Fatal(err)
	}
	c := h.Join("")
	if ok, err := h.SetWindowWarnings(c.id, json.RawMessage(`[{"code":"W016","plugin":"acme","params":{"widget":"acme:w","target":"acme:x","slot":"top"}}]`)); !ok || err != nil {
		t.Fatalf("set = %v %v", ok, err)
	}
	if got := strings.Join(warningTexts(h), "\n"); !strings.Contains(got, "W016 acme") {
		t.Fatalf("warnings before = %s", got)
	}
	h.mu.Lock()
	for range clientBuffer { // hello と合わせて 1 つあふれる
		h.send(c.conn, "ping", nil)
	}
	h.mu.Unlock()
	if got := strings.Join(warningTexts(h), "\n"); strings.Contains(got, "W016") {
		t.Fatalf("warnings after the window was cut = %s", got)
	}
}

// warningTexts は、今の warning の 1 行ずつ（AI の actions に出す形）
func warningTexts(h *Hub) []string {
	out := []string{}
	for _, w := range h.Warnings() {
		out = append(out, w.String())
	}
	return out
}
