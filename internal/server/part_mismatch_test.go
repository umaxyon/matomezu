package server

import (
	"strings"
	"testing"
)

// 部品が、それを動かす matomezu より新しいと届いたら、参加していない会話にも、利用者が話しかけたターンに 1 度だけ AI に伝える。
// 起こす知らせで始まったターンには伝えない。食い違いが変われば、もう 1 度伝える。受けた事はいつも返す
func TestPartMismatchIsToldOncePerSession(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	talk := func(body string) string {
		got, _ := call(t, "POST", s.URL+"/api/ai/talked", body, nil)
		return got
	}
	m := `"partMismatch":{"program":"Claude Code","partVersion":"0.3.2","exe":"/old/matomezu","version":"0.3.1","remove":"claude plugin uninstall matomezu@matomezu"}`
	if got := talk(`{"sessionId":"S9","woken":true,` + m + `}`); strings.Contains(got, "is newer than") || !strings.Contains(got, `"partMismatchSeen":true`) {
		t.Fatalf("woken turn = %q", got)
	}
	if got := talk(`{"sessionId":"S9",` + m + `}`); !strings.Contains(got, "is newer than") || !strings.Contains(got, "/old/matomezu update") {
		t.Fatalf("first = %q", got)
	}
	if got := talk(`{"sessionId":"S9",` + m + `}`); strings.Contains(got, "is newer than") || !strings.Contains(got, `"partMismatchSeen":true`) {
		t.Fatalf("second = %q", got)
	}
	if got := talk(`{"sessionId":"S8",` + m + `}`); !strings.Contains(got, "is newer than") {
		t.Fatalf("another session = %q", got)
	}
	changed := strings.Replace(m, `"0.3.1"`, `"0.3.0"`, 1)
	if got := talk(`{"sessionId":"S9",` + changed + `}`); !strings.Contains(got, "0.3.0") {
		t.Fatalf("changed = %q", got)
	}
	if got := talk(`{"sessionId":"S9"}`); strings.Contains(got, "partMismatchSeen") {
		t.Fatalf("without partMismatch = %q", got)
	}
}
