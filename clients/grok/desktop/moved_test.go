package desktop

import (
	"testing"
	"time"
)

func TestMovedFrom(t *testing.T) {
	now := time.Now()
	to := func(from, folder string, ago time.Duration) Moving {
		return Moving{From: from, To: folder, At: now.Add(-ago)}
	}
	for name, c := range map[string]struct {
		folder  string
		movings []Moving
		want    string
	}{
		"same folder":                  {`C:\wk\new`, []Moving{to("A", `C:\wk\new`, time.Second)}, "A"},
		"written in another way":       {"/c:/wk/New", []Moving{to("A", `C:\wk\new\`, time.Second)}, "A"},
		"WSL's two names":              {`\\wsl.localhost\Ubuntu\home\u\p`, []Moving{to("A", `\\wsl$\Ubuntu\home\u\p`, time.Second)}, "A"},
		"another folder":               {`C:\wk\new2`, []Moving{to("A", `C:\wk\new`, time.Second)}, ""},
		"long ago":                     {`C:\wk\new`, []Moving{to("A", `C:\wk\new`, movingFor+time.Second)}, ""},
		"two went there":               {`C:\wk\new`, []Moving{to("A", `C:\wk\new`, time.Second), to("B", `C:\wk\new`, time.Second)}, ""},
		"two went there, one long ago": {`C:\wk\new`, []Moving{to("A", `C:\wk\new`, movingFor+time.Second), to("B", `C:\wk\new`, time.Second)}, ""},
		"the conversation it wrote":    {`C:\wk\new`, []Moving{to("C", `C:\wk\new`, time.Second)}, ""},
		"no folder":                    {"", []Moving{to("A", `C:\wk\new`, time.Second)}, ""},
	} {
		if got := MovedFrom(Input{ConversationID: "C", WorkspaceRoots: []string{c.folder}}, c.movings, now); got != c.want {
			t.Errorf("%s: %q, want %q", name, got, c.want)
		}
	}
}
