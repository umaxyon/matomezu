//go:build embed

package server

import "encoding/json"

// withDevGuides は、リリースの実行ファイルでは何も差し替えない（開発用の指針の差し替えは dev_guides.go）
func withDevGuides(out json.RawMessage, _ string) json.RawMessage { return out }

// devGuidesFile は、リリースの実行ファイルではいつも空
func devGuidesFile() string { return "" }
