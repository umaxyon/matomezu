package plugin

// State は、入れた追加プラグイン 1 つの様子（常駐が答え、matomezu list-plugins が 1 行に書く）
type State struct {
	ID      string `json:"id"`
	Version string `json:"version,omitempty"` // 外した物には無い
	// on（有効）・off（利用者が無効にした）・unmet（依存先が足りずに無効で組んだ）・failed（有効にしたのに組めず、常駐が無効に戻した）・
	// dropped（立つときに読めずに外した）
	State  string  `json:"state"`
	Warned bool    `json:"warned,omitempty"` // 有効だが定義の一部が効いていない（設定画面の行と同じ）
	Unmet  []Unmet `json:"unmet,omitempty"`
	Reason string  `json:"reason,omitempty"` // failed の訳
}
