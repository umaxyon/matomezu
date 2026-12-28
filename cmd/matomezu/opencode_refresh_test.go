package main

import (
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

func TestOpencodeRefreshReports(t *testing.T) {
	t.Parallel()
	var calls []string
	api := func(path string) agenthook.API {
		return func(body []byte) ([]byte, error) {
			calls = append(calls, path+" "+string(body))
			return nil, nil
		}
	}
	list := &opencodeClearable{host: "", api: api}
	list.tell() // まだ届いていない集まりは伝えない
	readOpencodeRefresh(strings.NewReader(`{"result":"ready"}
{"session":"a","result":"ready"}
{"session":"b","result":"interrupted"}
{"session":"a","result":"failed"}
{"clearable":["a","b"]}
{"clearable":[]}`), api, list)
	list.tell() // つなぎ直した
	none := aiwire.ClearablePath + ` {"host":"","hostSpace":"","sessions":[]}`
	if len(calls) != 5 || calls[2] != aiwire.ClearablePath+` {"host":"","hostSpace":"","sessions":["a","b"]}` || calls[3] != none || calls[4] != none || calls[0] != aiwire.RefreshReadyPath+` {"sessionId":"a"}` || calls[1] != aiwire.RefreshAckPath+` {"session":"a","mode":"clear","result":"failed"}` {
		t.Fatalf("reports: %v", calls)
	}
}
