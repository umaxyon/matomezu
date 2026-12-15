package storage

import (
	"database/sql"
	"encoding/json"
)

// droppedPageTextColors は、やめたページの設定の項目（文字の色の上書き。文字の色は利用者の設定の項目だけで変える）
const droppedPageTextColors = "@matomezu/base:page-text-colors"

// droppedBackgroundPrint は、やめたページの設定の項目（背景の印刷。印刷プレビューの設定の項目 1 つで選ぶ。前の値は引き継がない）
const droppedBackgroundPrint = "@matomezu/base:background-print"

// dropPageSetting は、ページの設定 settings から、やめた項目 setting の値を外す移し替えを返す。
// ほかのキーの順と値、書いた時刻は変えず、変えた行の版を 1 上げる。項目が 1 つも残らなければ settings ごと外す。
// レコード（変更提案郵便に乗ったアクションなど）は見ない
func dropPageSetting(setting string) func(tx *sql.Tx) error {
	return func(tx *sql.Tx) error {
		pages, err := pageBodies(tx)
		if err != nil {
			return err
		}
		for id, body := range pages {
			next, ok := withoutPageSetting(body, setting)
			if !ok {
				continue
			}
			if _, err := tx.Exec(`UPDATE pages SET body = ?, version = version + 1 WHERE id = ?`, string(next), id); err != nil {
				return err
			}
		}
		return nil
	}
}

// withoutPageSetting は、ページ body の設定から項目 setting を外した物を返す（持たなければ false）
func withoutPageSetting(body json.RawMessage, setting string) (json.RawMessage, bool) {
	var raw struct {
		Settings json.RawMessage `json:"settings"`
	}
	var held map[string]json.RawMessage
	if json.Unmarshal(body, &raw) != nil || json.Unmarshal(raw.Settings, &held) != nil {
		return nil, false
	}
	if _, ok := held[setting]; !ok {
		return nil, false
	}
	if len(held) == 1 {
		return withField(body, "settings", nil)
	}
	settings, ok := withField(raw.Settings, setting, nil)
	if !ok {
		return nil, false
	}
	return withField(body, "settings", settings)
}
