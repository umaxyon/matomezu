package server

// 部品を配る AI のプログラムの並び（AI を参加させる手順のダイアログが読む）。AI ごとの事情は立てる側（cmd/matomezu の aiClients）が持ち、
// 常駐は渡された並びを画面に渡すだけ。ビジターの窓には渡さない（visitorData に無い）

// AIProgram は、部品を配る AI のプログラム 1 つ: 名前（部品の組の名前）・利用者に見せる名前・部品を入れる、端末で打つコマンド・初めの会話でフックの承認を利用者に聞くか・
// 部品を入れる利用者に知らせておく事の名前（文は画面が持つ。無ければ空）・参加する会話を開く、端末で打つコマンド（決まった開き方が無ければ空）
type AIProgram struct {
	ID            string   `json:"id"`
	Title         string   `json:"title"`
	Command       string   `json:"command"`
	AsksHookTrust bool     `json:"asksHookTrust"`
	Tips          []string `json:"tips,omitempty"`
	Open          string   `json:"open,omitempty"`
	TrustTip      string   `json:"trustTip,omitempty"` // 止めたフックを承認する、端末のほかの所の名前（文は画面が持つ。無ければ空）
}

// SetAIPrograms は、部品を配る AI のプログラムの並びを入れる
func (h *Hub) SetAIPrograms(programs []AIProgram) {
	h.aiPrograms.Store(&programs)
}

// AIPrograms は、部品を配る AI のプログラムの並び（渡されていなければ空）
func (h *Hub) AIPrograms() []AIProgram {
	if p := h.aiPrograms.Load(); p != nil {
		return *p
	}
	return nil
}
