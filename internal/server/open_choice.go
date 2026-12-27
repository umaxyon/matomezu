package server

import (
	"net/http"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// aiOpenChoice は、AI のプログラムの画面に部品が出す、matomezu を開くボタンの様子を答える。
// 答えは AI も読めるので、印・タブの鍵・合言葉・cookie のコードを入れない
func (o Options) aiOpenChoice(w http.ResponseWriter, r *http.Request) {
	var req aiwire.OpenChoiceAsk
	if !readJSON(w, r, &req) {
		return
	}
	if req.Done {
		o.Panes.Released(req.SessionID, req.Tools)
	}
	busy := o.Panes.Busy(req.SessionID)
	if req.Press && !busy {
		o.Panes.Press(req.SessionID)
	}
	settings, _ := o.Hub.Data()
	show, words, err := o.Hub.engine.OpenChoice(settings, o.Hub.UserLang())
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, aiwire.OpenChoice{Show: show, UsualOpen: o.Hub.usualWindow(), Busy: busy, Words: words})
}
