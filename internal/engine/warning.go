package engine

import "encoding/json"

// Warning は warning 1 つ: 番号（W と 3 桁）・どのプラグインの warning か（決まったプラグインの物でなければ空）・値を埋めた文（web/src/core/warnings.ts の WarningLine）。
// 同じ warning かは == で比べる。無いことは、ゼロ値で表す
type Warning struct {
	Code   string `json:"code"`
	Plugin string `json:"plugin"`
	Text   string `json:"text"`
}

// String は、常駐のログと AI の actions に出す 1 行（warnings.ts の warningText と同じ形。無ければ空）
func (w Warning) String() string {
	if w == (Warning{}) {
		return ""
	}
	return w.Code + " " + w.Plugin + ": " + w.Text
}

// warningOf は、エンジンが返した warning 1 つ（無ければ null）を読む
func warningOf(line string) (w Warning, err error) {
	err = json.Unmarshal([]byte(line), &w)
	return w, err
}
