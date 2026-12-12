package server

import "github.com/umaxyon/matomezu/internal/plugin"

// addFromDir は、テストで開発者プロジェクトのフォルダ dir を変換してそのまま足す（保管庫へ写さない。同じ id の物は入れ替え、無効に戻す）
func (h *Hub) addFromDir(dir string) (string, error) {
	b, err := plugin.Build(dir, h.engine.Modules())
	if err != nil {
		return "", err
	}
	if err := plugin.BuiltinDependency(b.Manifest, h.engine.Builtin); err != nil {
		return "", err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	return b.Manifest.ID, h.addPlugin(b)
}
