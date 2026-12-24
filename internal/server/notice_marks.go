package server

// AI に渡す文の、知らせの頭にならない行の印。知らせの頭（matomezu …:）と利用者の頼みの印は行の頭で見分けるので、JSON の文字列に包まない所に、ほかの者の書いた文字列や
// プラグインの文が入る行と、1 行の上限で分けた続きの行の頭に付ける。AI には joinedAllowText と MCP の説明（internal/mcp の instructions）が意味を伝える

import (
	"strings"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// lineBreaks は、AI のプログラムや端末が改行と見うる字を \n にそろえる（エンジンの notice-marks.ts と同じ集合）
var lineBreaks = strings.NewReplacer("\r\n", "\n", "\r", "\n", "\v", "\n", "\f", "\n", "\u0085", "\n", "\u2028", "\n", "\u2029", "\n")

// markLines は、文 text のどの行の頭にも印を付けた文
func markLines(text string) string {
	return aiwire.NoHeadMark + markNextLines(text)
}

// markNextLines は、文 text の 2 行目からの頭に印を付けた文（1 行なら text のまま）
func markNextLines(text string) string {
	return strings.ReplaceAll(lineBreaks.Replace(text), "\n", "\n"+aiwire.NoHeadMark)
}
