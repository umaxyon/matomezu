package agenthook

import (
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// WithScale は、使った量 used と AI の上限 scale から、コンテキストの量を作る（量が分からなければ、読めない印のゼロ値）。使用量が読めても AI の上限が分からないときだけ、棒の共通の目安 250K を使う。
// 自動圧縮の設定は変えない。利用者が棒の上限を指定していれば、画面でそちらが優先される。
func WithScale(used, scale int64) aiwire.ContextUse {
	if used <= 0 {
		return aiwire.ContextUse{}
	}
	if scale <= 0 {
		scale = 250_000
	}
	return aiwire.ContextUse{Used: used, AIScale: scale}
}
