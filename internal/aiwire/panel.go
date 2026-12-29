package aiwire

// PanelPath は会話の横の画面専用の通信。Session は標準入力の引数でなく、呼び出し元の会話から決める。
const PanelPath = "api/ai/panel"

type PanelCall struct {
	Session string `json:"session"`
	Step    string `json:"step"`
	Ticket  string `json:"ticket,omitempty"`
	Key     string `json:"key,omitempty"`
	Serial  uint64 `json:"serial,omitempty"`
	Mode    string `json:"mode,omitempty"`
	Method  string `json:"method,omitempty"`
	Path    string `json:"path,omitempty"`
	Input   string `json:"input,omitempty"`
	Body    string `json:"body,omitempty"`
}

type PanelEvent struct {
	Name string `json:"name"`
	Data string `json:"data"`
}

type PanelResult struct {
	State  string       `json:"state"`
	Ticket string       `json:"ticket,omitempty"`
	Status int          `json:"status,omitempty"`
	Body   string       `json:"body,omitempty"`
	Events []PanelEvent `json:"events,omitempty"`
}
