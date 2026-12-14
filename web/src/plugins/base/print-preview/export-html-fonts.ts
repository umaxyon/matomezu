// HTML の書き出しに入れる字のファイルを選ぶ: @font-face の unicode-range（字の範囲）が、書き出す物の字に当たる物だけを入れる
// （字のファイルは字の範囲ごとに分かれているので、使う字の分だけで済む）

// 字の範囲 1 つ（両端を含む符号の番号）
export interface CodeRange {
  from: number
  to: number
}

// unicode-range の値（"U+0-FF, U+4E00-4FFF, U+30??" など）を字の範囲に読む。値が無いか空なら、全部の字（null）
export function parseUnicodeRange(value: string): readonly CodeRange[] | null {
  const parts = value
    .split(",")
    .map(p => p.trim())
    .filter(p => p !== "")
  if (parts.length === 0) return null
  return parts.flatMap((p): CodeRange[] => {
    const m = /^u\+([0-9a-f?]+)(?:-([0-9a-f]+))?$/i.exec(p)
    if (!m) return []
    const head = m[1] ?? ""
    if (head.includes("?")) return [{ from: hex(head.replaceAll("?", "0")), to: hex(head.replaceAll("?", "f")) }]
    return [{ from: hex(head), to: hex(m[2] ?? head) }]
  })
}

const hex = (s: string): number => Number.parseInt(s, 16)

// 文字 text に使われている字の符号の番号
export function codePointsOf(text: string): ReadonlySet<number> {
  const out = new Set<number>()
  for (const ch of text) {
    const c = ch.codePointAt(0)
    if (c !== undefined) out.add(c)
  }
  return out
}

// 字の範囲 ranges（null は全部）に、字 used のどれかが入るか
export function rangesHit(ranges: readonly CodeRange[] | null, used: ReadonlySet<number>): boolean {
  if (ranges === null) return used.size > 0
  for (const c of used) if (ranges.some(r => r.from <= c && c <= r.to)) return true
  return false
}
