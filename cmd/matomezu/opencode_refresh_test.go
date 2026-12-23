package main

import (
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

func TestOpencodeRefreshReports(t *testing.T) {
	t.Parallel()
	var calls []string
	readOpencodeRefresh(strings.NewReader(`{"result":"ready"}
{"session":"a","result":"ready"}
{"session":"b","result":"interrupted"}
{"session":"a","result":"failed"}`), func(path string) hookAPI {
		return func(body []byte) ([]byte, error) {
			calls = append(calls, path+" "+string(body))
			return nil, nil
		}
	})
	if len(calls) != 2 || calls[0] != aiwire.RefreshReadyPath+` {"sessionId":"a"}` || calls[1] != aiwire.RefreshAckPath+` {"session":"a","mode":"clear","result":"failed"}` {
		t.Fatalf("reports: %v", calls)
	}
}
