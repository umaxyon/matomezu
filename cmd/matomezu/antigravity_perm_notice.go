//go:build !embed

// 開発用のビルドでだけ、Antigravity デスクトップ版の許可待ち監視が壊れたことを、次のターン開始時に AI へ 1 度だけ伝える。
// リリースの実行ファイル（ビルドタグ embed）では何もしない（antigravity_perm_notice_off.go）

package main

import (
	"encoding/json"
	"os"
	"path/filepath"

	agyperm "github.com/umaxyon/matomezu/clients/antigravity/permission"
)

const agyPermBrokenFile = "antigravity-permission-broken.json"

type agyPermBrokenRecord struct {
	Signature string `json:"signature"`
	Summary   string `json:"summary"`
	Reported  bool   `json:"reported"`
}

// noteAgyPermBroken は、非公開の口の壊れを記録する（同じハブ版・口・種類の組み合わせをすでに報告済みなら上書きしない）
func noteAgyPermBroken(homeDir string, err agyperm.HubError) {
	if homeDir == "" {
		return
	}
	sig := err.HubVersion + "|" + err.Endpoint + "|" + err.Kind
	path := filepath.Join(homeDir, agyPermBrokenFile)
	if raw, rerr := os.ReadFile(path); rerr == nil {
		var prev agyPermBrokenRecord
		if json.Unmarshal(raw, &prev) == nil && prev.Signature == sig && prev.Reported {
			return
		}
	}
	writeAgyPermBroken(path, agyPermBrokenRecord{Signature: sig, Summary: err.String()})
}

// clearAgyPermBroken は、非公開の口が回復したので壊れの記録を消す
func clearAgyPermBroken(homeDir string) {
	if homeDir == "" {
		return
	}
	_ = os.Remove(filepath.Join(homeDir, agyPermBrokenFile))
}

// takeAgyPermBrokenNotice は、未報告の壊れがあれば AI へ渡す短い診断文を 1 度だけ返し、報告済みとして書き直す
func takeAgyPermBrokenNotice(homeDir string) string {
	if homeDir == "" {
		return ""
	}
	path := filepath.Join(homeDir, agyPermBrokenFile)
	raw, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	var rec agyPermBrokenRecord
	if json.Unmarshal(raw, &rec) != nil || rec.Reported || rec.Summary == "" {
		return ""
	}
	rec.Reported = true
	writeAgyPermBroken(path, rec)
	return "matomezu (dev): Antigravity desktop permission polling failed (" + rec.Summary + "). Check antigravity-permission.log in matomezu home; the ? indicator is suppressed until recovered."
}

func writeAgyPermBroken(path string, rec agyPermBrokenRecord) {
	b, err := json.Marshal(rec)
	if err != nil {
		return
	}
	tmp := path + ".tmp"
	if os.WriteFile(tmp, b, 0o600) != nil {
		return
	}
	_ = os.Rename(tmp, path)
}
