// 横断検索の結果の行で、入力した言葉に当たった所を探す純関数: 入力を空白で分けた語のどれにでも当たる所（大文字小文字は分けない）を、
// 前から順に text の中の [始め, 終わり)（UTF-16 の位置）で返す（重なる・続く当たりは 1 つにまとめる）。語が無ければ空
import { escapeRegExp } from "../utils/escape-reg-exp"

export function hitRanges(text: string, input: string): [number, number][] {
  const words = [...new Set(input.split(/\s+/).filter(w => w !== ""))].sort((a, b) => b.length - a.length)
  if (words.length === 0 || text === "") return []
  const pattern = new RegExp(words.map(escapeRegExp).join("|"), "giu")
  const ranges: [number, number][] = []
  let at = 0
  for (const m of text.matchAll(pattern)) {
    const start = m.index ?? 0
    if (m[0] === "" || start < at) continue
    const end = start + m[0].length
    const last = ranges[ranges.length - 1]
    if (last !== undefined && last[1] === start) last[1] = end
    else ranges.push([start, end])
    at = end
  }
  return ranges
}
