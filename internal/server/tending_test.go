package server

import (
	"encoding/json"
	"slices"
	"testing"
)

// 窓が進めているレコードは、全部の窓の分を合わせて知らせ、窓が離れたら外す
func TestTendedRecordsFollowTheWindows(t *testing.T) {
	t.Parallel()
	_, hub := joinWorld(t, joinStore(t))
	told := watchEvents(hub, "tended-records")
	a, b := hub.Join(""), hub.Join("")
	tend := func(c *client, seq int64, records ...string) {
		hub.SetView(c.id, json.RawMessage(`{}`), Locks{Tending: records}, nil, "", false, seq)
	}
	tend(a, 1, "t2", "t1")
	tend(b, 1, "t1")
	if got := hub.TendedRecords(); !slices.Equal(got, []string{"t1", "t2"}) {
		t.Fatalf("tended = %v", got)
	}
	tend(b, 2)
	tend(a, 1) // 古い番号の知らせ
	if got := told(); len(got) != 1 || got[0] != `{"records":["t1","t2"]}` {
		t.Fatalf("told = %v", got)
	}
	hub.Leave(a.conn)
	if got := told(); len(got) != 1 || got[0] != `{"records":[]}` {
		t.Fatalf("told after the window left = %v", got)
	}
	if got := hub.VisitorData(map[string]any{"tendedRecords": hub.TendedRecords()}); got["tendedRecords"] != nil {
		t.Fatalf("visitor data = %v", got)
	}
}
