package main

// matomezu open: cookie のコード付きでブラウザを開かせる

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"

	"github.com/umaxyon/matomezu/internal/home"
)

type openCmd struct{}

// Run は、cookie のコード付きでブラウザを開かせる（画面 cookie が切れたブラウザを、利用者が自分で渡し直す）。常駐が立っていなければ立てる
func (c *openCmd) Run() error {
	f := devHere(serverFlags{})
	h, err := openHome()
	if err != nil {
		return err
	}
	s, err := ensure(h, f)
	if err != nil {
		return err
	}
	tellResident(os.Stderr, h, s)
	return openBrowser(s)
}

func openBrowser(s *home.Server) error {
	out, _, _, err := send(s, http.MethodPost, "api/open", nil, nil)
	if err != nil {
		return err
	}
	var done struct {
		OK     bool   `json:"ok"`
		Reason string `json:"reason"`
		Detail string `json:"detail"`
	}
	if err := json.Unmarshal(out, &done); err != nil {
		return err
	}
	if !done.OK {
		return fmt.Errorf("the browser could not be opened: %s %s", done.Reason, done.Detail)
	}
	return nil
}
