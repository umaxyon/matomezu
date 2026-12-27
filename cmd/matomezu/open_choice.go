package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/mcp"
)

type claudeOpenChoiceCmd struct {
	Session string `required:"" help:"The session id."`
	Start   bool   `help:"Start matomezu when it is not running."`
	Usual   bool   `help:"Open matomezu in the user's usual browser too (as matomezu open does), starting it when it is not running."`
}

// openChoiceLine は、部品に出す 1 行。Running が false なら、常駐が立っていない（ほかの項目は無い）
type openChoiceLine struct {
	Running bool   `json:"running"`
	URL     string `json:"url,omitempty"`
	*aiwire.OpenChoice
}

// Run は、matomezu を開くボタンの様子を部品に出す。Usual なら、先に通常のブラウザで開く
func (c claudeOpenChoiceCmd) Run() error {
	claudeDev()
	h, err := openHome()
	if err != nil {
		return err
	}
	var s *home.Server
	if c.Start || c.Usual {
		s, err = ensure(h, devHere(serverFlags{}))
	} else {
		s, err = running(h)
	}
	if err != nil {
		return err
	}
	if c.Usual {
		if err := openBrowser(s); err != nil {
			return err
		}
	}
	if s == nil {
		return writeOpenChoice(os.Stdout, c.Session, "", nil)
	}
	return writeOpenChoice(os.Stdout, c.Session, s.URL, func(body []byte) ([]byte, error) {
		out, _, _, err := send(s, http.MethodPost, aiwire.OpenChoicePath, body, nil)
		return out, err
	})
}

// writeOpenChoice は、画面の URL が url の常駐 api（立っていなければ nil）に会話 session のボタンの様子を訊いて、1 行で書く。
// この口を知らない古い常駐なら、ボタンを出さないと書く
func writeOpenChoice(out io.Writer, session, url string, api hookAPI) error {
	line := openChoiceLine{Running: api != nil, URL: url}
	if api != nil {
		line.OpenChoice = &aiwire.OpenChoice{}
		body, _ := json.Marshal(aiwire.SessionRequest{SessionID: session})
		got, err := api(body)
		var host *mcp.HostError
		if errors.As(err, &host) && host.Code == http.StatusNotFound {
			line.Words = map[string]string{}
		} else if err != nil {
			return err
		} else if err := json.Unmarshal(got, line.OpenChoice); err != nil {
			return err
		}
	}
	b, err := json.Marshal(line)
	if err != nil {
		return err
	}
	_, err = fmt.Fprintln(out, string(b))
	return err
}
