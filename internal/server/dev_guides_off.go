//go:build embed

package server

import "encoding/json"

// withDevGuides は、リリースの実行ファイルでは何も差し替えない（開発用の指針の差し替えは dev_guides.go）
func withDevGuides(out json.RawMessage) json.RawMessage { return out }
