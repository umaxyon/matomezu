package engine

import "encoding/json"

// PackedForMail は、郵便添付にする物をまとめた答え（plugins/base/mail/carry.ts の PackedForMail）: 足りない行の id（Needs）か、添えられない訳（Refused）か、
// 運搬ファイルの中身（File）と中の物が指すアセット（Assets）と郵便添付の札（Attachment。ファイルの id・大きさ・時点はまだ無い）
type PackedForMail struct {
	Needs      []string                   `json:"needs"`
	Refused    string                     `json:"refused"`
	File       string                     `json:"file"`
	Assets     []string                   `json:"assets"`
	Attachment map[string]json.RawMessage `json:"attachment"`
}

// PackedForMail は、書庫のフォルダの行の全部 folders とページの行 pages で、物 entry を郵便添付にまとめる。asked は、もう行を頼んだ物の id
func (e *Engine) PackedForMail(pages, folders []json.RawMessage, entry string, asked []string) (out PackedForMail, err error) {
	in, err := json.Marshal(map[string]any{
		"pages": append([]json.RawMessage{}, pages...), "folders": append([]json.RawMessage{}, folders...),
		"entry": entry, "asked": append([]string{}, asked...),
	})
	if err != nil {
		return out, err
	}
	defer e.lock(&err)()
	err = json.Unmarshal([]byte(e.packedForMail(string(in))), &out)
	return out, err
}
