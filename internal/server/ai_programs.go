package server

// 部品を配る AI のプログラムの並び（AI を参加させる手順のダイアログが読む）。AI ごとの事情は立てる側（cmd/matomezu の aiClients）が持ち、
// 常駐は渡された並びを画面に渡すだけ。ビジターの窓には渡さない（visitorDataKeys に無い）

// AIProgram は、部品を配る AI のプログラム 1 つ: 名前（部品の組の名前）・利用者に見せる名前・部品を入れる、端末で打つコマンド・初めの会話でフックの承認を利用者に聞くか・
// 参加する会話の開き方（決まった開き方が無ければ nil）
type AIProgram struct {
	ID            string         `json:"id"`
	Title         string         `json:"title"`
	Command       string         `json:"command"`
	AsksHookTrust bool           `json:"asksHookTrust"`
	Open          *AIProgramOpen `json:"open,omitempty"`
}

// AIProgramOpen は、参加する会話を開く、端末で打つコマンドと、それが常駐の OS で動くか（動かなければ WSL で打つ）
type AIProgramOpen struct {
	Command string `json:"command"`
	Here    bool   `json:"here"`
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
