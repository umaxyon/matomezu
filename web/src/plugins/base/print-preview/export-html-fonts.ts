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

// 文字 text に使われている字の符号の番号。印や字母を分けて書いた字は、合成した字（NFC）で描かれるので、その番号も入れる
export function codePointsOf(text: string): ReadonlySet<number> {
  const out = new Set<number>()
  for (const ch of text + text.normalize("NFC")) {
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

// 字体の並び（font-family の値）を、字体の名前（引用符を外し、小文字にした物）の並びに読む
export function familyOrder(value: string): string[] {
  return value
    .split(",")
    .map(f =>
      f
        .trim()
        .replace(/^["']|["']$/g, "")
        .toLowerCase(),
    )
    .filter(f => f !== "")
}

// 書き出しの候補の @font-face 1 つ（字体の名前・太さ・形・字の範囲）
export interface FaceCandidate {
  family: string
  weight: string
  style: string
  ranges: readonly CodeRange[] | null
}

// 入れる @font-face を選ぶ（faces と同じ順の真偽）。字体の並び order に入る字体は、字 used の 1 字ごとに（太さと形ごとに）、
// その字を受け持つ並びの最初の字体の物だけを入れる（ページの字は、どの字も並びの前の字体で描かれる）。並びに無い字体は、字に当たる物を入れる
export function facesToCopy(
  faces: readonly FaceCandidate[],
  used: ReadonlySet<number>,
  order: readonly string[],
): boolean[] {
  const rank = new Map(order.map((f, i) => [f, i]))
  const keep = faces.map(f => !rank.has(f.family.toLowerCase()) && rangesHit(f.ranges, used))
  const groups = new Map<string, number[]>() // 太さと形 → 並びに入る字体の @font-face（並びの順）
  faces.forEach((f, i) => {
    if (!rank.has(f.family.toLowerCase())) return
    const key = `${f.weight}/${f.style}`
    groups.set(key, [...(groups.get(key) ?? []), i])
  })
  for (const list of groups.values()) {
    const sorted = [...list].sort(
      (a, b) =>
        (rank.get(faces[a]?.family.toLowerCase() ?? "") ?? 0) - (rank.get(faces[b]?.family.toLowerCase() ?? "") ?? 0),
    )
    for (const c of used) {
      const hit = sorted.find(i => {
        const ranges = faces[i]?.ranges
        return ranges === null || ranges?.some(r => r.from <= c && c <= r.to)
      })
      if (hit !== undefined) keep[hit] = true
    }
  }
  return keep
}
