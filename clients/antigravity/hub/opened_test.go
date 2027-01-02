package hub

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

// 同じハブに問い合わせ、画面に出ていない会話も含めて次のページまで読む。次の印が繰り返されたら止める
func TestOpenedConversations(t *testing.T) {
	calls := 0
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		var req map[string]any
		if r.URL.Path != "/product.v1.ConversationService/ListConversations" || r.Header.Get("x-antigravity-csrf-token") != "key" ||
			json.NewDecoder(r.Body).Decode(&req) != nil || req["includeArchived"] != false || req["pageSize"] != float64(100) {
			t.Error("unexpected list request")
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if calls == 1 {
			io.WriteString(w, `{"conversations":[{"id":"A"},{"id":"child","metadata":{"parentConversationId":"A"}},{"id":"old","annotations":{"archived":true}},{}],"nextPageToken":"more"}`)
			return
		}
		if calls != 2 || req["pageToken"] != "more" {
			t.Error("unexpected page")
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		io.WriteString(w, `{"conversations":[{"id":"B","state":{"runState":"RUN_STATE_IDLE"}}],"nextPageToken":"more"}`)
	}))
	defer s.Close()
	client := Client{Address: strings.TrimPrefix(s.URL, "http://"), Token: "key"}
	if got := client.Opened(); !slices.Equal(got, []string{"A", "B"}) {
		t.Fatalf("opened = %v", got)
	}
}

// 読めないハブの代わりに、別のハブや前回の一覧を使わない
func TestOpenedUnavailable(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		io.WriteString(w, `{"conversations":[{"id":"other"}]}`)
	}))
	defer s.Close()
	client := Client{Address: strings.TrimPrefix(s.URL, "http://"), Token: "key"}
	if got := client.Opened(); len(got) != 0 {
		t.Fatalf("opened = %v", got)
	}
}
