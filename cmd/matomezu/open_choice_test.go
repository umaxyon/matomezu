package main

import (
	"bytes"
	"errors"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/mcp"
)

func TestTheOpenChoiceLine(t *testing.T) {
	t.Parallel()
	answers := func(answer string, err error) agenthook.API {
		return func(body []byte) ([]byte, error) {
			if string(body) != `{"sessionId":"s"}` {
				t.Errorf("asked %s", body)
			}
			return []byte(answer), err
		}
	}
	for _, c := range []struct {
		name string
		api  agenthook.API
		want string
	}{
		{"not running", nil, `{"running":false}`},
		{"running", answers(`{"show":true,"usualOpen":true,"busy":false,"words":{"open":"開く"}}`, nil), `{"running":true,"url":"http://127.0.0.1:5300/","show":true,"usualOpen":true,"busy":false,"words":{"open":"開く"}}`},
		{"an old server", answers("", &mcp.HostError{Code: 404}), `{"running":true,"url":"http://127.0.0.1:5300/","show":false,"usualOpen":false,"busy":false,"words":{}}`},
	} {
		url := "http://127.0.0.1:5300/"
		if c.api == nil {
			url = ""
		}
		var out bytes.Buffer
		if err := writeOpenChoice(&out, aiwire.OpenChoiceAsk{SessionID: "s"}, url, c.api); err != nil || out.String() != c.want+"\n" {
			t.Errorf("%s: %q %v", c.name, out.String(), err)
		}
	}
	var out bytes.Buffer
	if err := writeOpenChoice(&out, aiwire.OpenChoiceAsk{SessionID: "s"}, "http://127.0.0.1:5300/", answers("", errors.New("no answer"))); err == nil || out.Len() != 0 {
		t.Errorf("an unreadable answer = %q %v", out.String(), err)
	}
}
