// ページの字のフォント Noto Sans JP・KR・SC・TC（@fontsource。字の範囲ごとに分けた woff2）を画面に配り、字の幅の表を作る。
//   bun scripts/fonts.ts copy <dir>  ふつう（400）と太字（700）の woff2 と、それを読む page-fonts.css と、画面が先に読む字の範囲を指す字 first.json（字体の名前 → 字）を <dir> に置く
//   bun scripts/fonts.ts widths [<file>]  字の幅の表（無ければ web/src/plugins/base/text/page-font-widths.ts）を、配る woff2 から作り直す
//   bun scripts/fonts.ts check <dir>  copy で置いた @font-face のどれで描いても、字の幅が表と同じかを確かめる（違う字を出して 1 で終わる）
// 幅は配るファイルそのものから読むので、測る字と描く字が同じになる。
// 字の幅は、どの字体で描いても 1 つに決める: 前の字体にある字を後ろの字体が違う幅で持つときは、後ろの字体の unicode-range からその字を外す（前の字体で描く）
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib"
import * as fontkit from "fontkit"

// 配る字体。並びは幅を決める順（前の字体の幅が勝つ）
export const FONTS = ["noto-sans-jp", "noto-sans-kr", "noto-sans-sc", "noto-sans-tc"] as const
type FontName = (typeof FONTS)[number]
const WEIGHTS = [400, 700] as const
const TABLE = "web/src/plugins/base/text/page-font-widths.ts"
const packageOf = (font: FontName) => `node_modules/@fontsource/${font}`

// その字体・太さの woff2 の @font-face（woff の予備は外す。配るのは woff2 だけ）
function faces(font: FontName, weight: number): string {
  return readFileSync(join(packageOf(font), `${weight}.css`), "utf8").replace(
    /, url\([^)]*\.woff\) format\('woff'\)/g,
    "",
  )
}

// unicode-range の値（U+xx, U+xx-yy の並び）の字
function rangePoints(value: string): number[] {
  return value.split(",").flatMap(part => {
    const [from, to] = part.trim().replace(/^U\+/i, "").split("-")
    const start = Number.parseInt(from ?? "", 16)
    const end = to === undefined ? start : Number.parseInt(to, 16)
    return Number.isNaN(start) ? [] : Array.from({ length: end - start + 1 }, (_, i) => start + i)
  })
}

// 字の並びを unicode-range の値に書く（続く字は xx-yy にまとめる）
function rangeValue(points: readonly number[]): string {
  const sorted = [...new Set(points)].sort((a, b) => a - b)
  const parts: string[] = []
  for (let i = 0; i < sorted.length; ) {
    let j = i
    while (j + 1 < sorted.length && (sorted[j + 1] as number) === (sorted[j] as number) + 1) j += 1
    const a = (sorted[i] as number).toString(16)
    parts.push(i === j ? `U+${a}` : `U+${a}-${(sorted[j] as number).toString(16)}`)
    i = j + 1
  }
  return parts.join(",")
}

// 配る @font-face の CSS（その太さ）。後ろの字体から、前の字体と幅の違う字を外す
function servedFaces(weight: number): string {
  const drop = conflicts(weight)
  return FONTS.map(font => {
    const own = drop.get(font)
    const css = faces(font, weight)
    if (!own?.size) return css
    return css.replace(/unicode-range:([^;]*);/g, (_, value: string) => {
      const kept = rangePoints(value).filter(p => !own.has(p))
      return `unicode-range: ${rangeValue(kept)};`
    })
  })
    .join("\n")
    .replace(/@font-face \{[^}]*unicode-range: ;\s*\}/g, "")
}

function copy(dir: string) {
  mkdirSync(join(dir, "files"), { recursive: true })
  const css = WEIGHTS.map(servedFaces).join("\n")
  for (const m of css.matchAll(/url\(\.\/files\/([^)]+\.woff2)\)[^}]*unicode-range:([^;]*);/g)) {
    const name = m[1] ?? ""
    const font = FONTS.find(f => name.startsWith(f + "-"))
    if (!font) throw new Error(name)
    copyFont(join(packageOf(font), "files", name), join(dir, "files", name), symbols(rangePoints(m[2] ?? "")))
  }
  writeFileSync(join(dir, "page-fonts.css"), css)
  // 先に読む字は、どの太さでも外していない字にする
  const drops = WEIGHTS.map(conflicts)
  const dropped = (font: FontName) => new Set(drops.flatMap(d => [...(d.get(font) ?? [])]))
  const first = Object.fromEntries(
    FONTS.map(font => [familyOf(faces(font, 400)), firstText(font, faces(font, 400), dropped(font))]),
  )
  writeFileSync(join(dir, "first.json"), JSON.stringify(first))
}

// @font-face の font-family（引用符を外した名前。Noto Sans JP など）
function familyOf(css: string): string {
  const name = /font-family:\s*'([^']+)'/.exec(css)?.[1]
  if (!name) throw new Error("no font-family")
  return name
}

// 画面が、ページを描く前に先に読む字の範囲（字体ごと）: @fontsource は番号の大きい範囲ほどよく使う字を入れる（日本語なら [119] がかなと句読点、[118] が英数字、小さい番号は使うことの少ない漢字）。
// 番号の大きい方から FIRST_RANGES 個と latin を先に読む
const FIRST_RANGES = 25
// 範囲の名前（[119] なら "119"、latin なら "latin"）と、その範囲の字
function rangesOf(font: FontName, css: string): { name: string; points: number[] }[] {
  const face = new RegExp(`${font}-\\[?([0-9a-z]+)\\]?-\\d+-normal \\*\\/[^}]*unicode-range:([^;]*);`, "g")
  return [...css.matchAll(face)].map(m => ({
    name: m[1] ?? "",
    points: rangePoints(m[2] ?? ""),
  }))
}
// 先に読む範囲ごとに、その範囲だけに入る字を 1 字ずつ並べた文（画面は、この字を描くための範囲を読む）。
// 配る @font-face から外した字（dropped。前の字体が描く字）は選ばない（その字では、この字体の範囲を読まない）
function firstText(font: FontName, css: string, dropped: ReadonlySet<number>): string {
  const ranges = rangesOf(font, css)
  const numbered = ranges.filter(r => /^\d+$/.test(r.name)).sort((a, b) => Number(b.name) - Number(a.name))
  const first = [...numbered.slice(0, FIRST_RANGES), ...ranges.filter(r => r.name === "latin")]
  const count = new Map<number, number>()
  for (const r of ranges) for (const p of r.points) count.set(p, (count.get(p) ?? 0) + 1)
  return first
    .map(r => {
      const own = r.points.find(p => count.get(p) === 1 && !dropped.has(p))
      return own === undefined ? "" : String.fromCodePoint(own)
    })
    .join("")
}

// fontkit の中の、ここで使う物（型に無いので、使う物だけ書く）
type Inside = {
  hmtx: { metrics: { length: number; get(i: number): { advance: number } } }
  _cmapProcessor: { lookup(cp: number): number }
  // woff2 の物だけが持つ
  _decompressed?: boolean
  _dataPos?: number
  directory?: {
    totalCompressedSize: number
    tables: Record<string, { offset: number; length: number; transformLength?: number }>
  }
  stream: { pos: number; readBuffer(n: number): Uint8Array; constructor: new (b: Uint8Array) => unknown }
}

// woff2 の brotli を node:zlib で解き、fontkit の解いた後の形にする（fontkit の _decompress と同じ手順）。
// fontkit の内部形式が合わないときは fontkit 自身に展開を任せる
function decompress(font: Inside) {
  const dir = font.directory
  if (font._decompressed || font._dataPos === undefined || !dir) return
  font.stream.pos = font._dataPos
  const compressed = font.stream.readBuffer(dir.totalCompressedSize)
  let size = 0
  for (const entry of Object.values(dir.tables)) {
    entry.offset = size
    size += entry.transformLength ?? entry.length
  }
  const Stream = font.stream.constructor
  const data = brotliDecompressSync(compressed)
  font.stream = new Stream(data) as Inside["stream"]
  font._decompressed = true
  return data
}

// 字幅は hmtx の advance で決まり、字の形を展開する必要はない
function advance(font: Inside, cp: number): number {
  return glyphWidth(font, font._cmapProcessor.lookup(cp))
}

function glyphWidth(font: Inside, id: number): number {
  const metrics = font.hmtx.metrics
  // hmtx は、advance の同じ後ろのグリフを省いて最後の 1 つで表す
  return metrics.get(Math.min(id, metrics.length - 1)).advance
}

// WebKit では CSS の "locl" 0 が効かない。配る範囲の記号のうち、言語別の字形で
// 幅が変わるものだけ、GSUB の置き換え先を元の字形にする。漢字などの置き換えは残す。
function symbols(points: number[]) {
  return points.filter(cp => /[\p{P}\p{S}]/u.test(String.fromCodePoint(cp)))
}

// OpenType の GSUB。今の配布物の locl は単一置換だけ。他の機能とも共用する表や
// 一部の字だけを直せない形式に変わったら、関係の無い字まで変えずに止める
function fixSymbolWidths(font: Inside, data: Buffer, points: number[]): boolean {
  const entry = font.directory?.tables.GSUB
  if (!entry) return false
  const table = data.subarray(entry.offset, entry.offset + entry.length)
  const u16 = (i: number) => table.readUInt16BE(i)
  const list = (i: number) => Array.from({ length: u16(i) }, (_, j) => u16(i + 2 + j * 2))
  const features = u16(6)
  const lookups = u16(8)
  const offsets = list(lookups)
  const local = new Set<number>()
  const other = new Set<number>()
  for (let i = 0; i < u16(features); i++) {
    const record = features + 2 + 6 * i
    const indices = table.toString("ascii", record, record + 4) === "locl" ? local : other
    for (const index of list(features + u16(record + 4) + 2)) indices.add(index)
  }

  // Coverage は字形の番号の並びか、続く番号をまとめた範囲の並び
  const coverage = (at: number) => {
    if (u16(at) === 1) return list(at + 2)
    if (u16(at) !== 2) throw new Error("unsupported locl coverage")
    const ids: number[] = []
    for (let i = 0; i < u16(at + 2); i++) {
      const range = at + 4 + 6 * i
      for (let id = u16(range); id <= u16(range + 2); id++) ids.push(id)
    }
    return ids
  }
  const targets = new Set(points.map(cp => font._cmapProcessor.lookup(cp)))
  targets.delete(0)
  let changed = false
  for (const index of local) {
    const relative = offsets[index]
    if (relative === undefined) throw new Error("invalid locl index")
    const lookup = lookups + relative
    if (u16(lookup) !== 1 || other.has(index)) throw new Error("unsupported locl lookup")
    for (const offset of list(lookup + 4)) {
      const sub = lookup + offset
      const format = u16(sub)
      const ids = coverage(sub + u16(sub + 2))
      if (format !== 1 && format !== 2) throw new Error("unsupported locl substitution")
      for (const [i, id] of ids.entries()) {
        if (!targets.has(id)) continue
        // 形式 1 は全体に足す差、形式 2 は字ごとの置き換え先
        const pos = format === 1 ? sub + 4 : sub + 6 + i * 2
        const to = format === 1 ? (id + u16(pos)) % 65536 : u16(pos)
        if (glyphWidth(font, id) === glyphWidth(font, to)) continue
        if (format === 1 && ids.length !== 1) throw new Error("shared locl delta")
        table.writeUInt16BE(format === 1 ? 0 : id, pos)
        changed = true
      }
    }
  }
  return changed
}

function copyFont(src: string, dest: string, points: number[]) {
  if (!points.length) return copyFileSync(src, dest)
  const font = fontkit.openSync(src) as fontkit.Font & Inside
  const data = decompress(font)
  if (!data || !font._dataPos) throw new Error(`cannot decompress ${src}`)
  if (!fixSymbolWidths(font, data, points)) return copyFileSync(src, dest)
  // woff2 は各表の長さを保ったまま Brotli で圧縮し直す。後ろにメタデータや私用の領域があれば位置が変わるので止める
  const header = readFileSync(src).subarray(0, font._dataPos)
  if (header.readUInt32BE(28) || header.readUInt32BE(40)) throw new Error(`extra woff2 data: ${src}`)
  const body = brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } })
  const padding = Buffer.alloc((4 - ((header.length + body.length) % 4)) % 4)
  header.writeUInt32BE(header.length + body.length + padding.length, 8)
  header.writeUInt32BE(body.length, 20)
  writeFileSync(dest, Buffer.concat([header, body, padding]))
}

// その字体・太さの字ごとの幅（1 em を 1000 にした値）。@font-face が受け持つ字（unicode-range）のうち、ファイルに字の形がある物だけ
const measured = new Map<string, Map<number, number>>()
function fontWidths(font: FontName, weight: number): Map<number, number> {
  const key = `${font}/${weight}`
  const have = measured.get(key)
  if (have) return have
  const widths = new Map<number, number>()
  for (const m of faces(font, weight).matchAll(/url\(\.\/files\/([^)]+\.woff2)\)[^}]*unicode-range:([^;]*);/g)) {
    const file = fontkit.openSync(join(packageOf(font), "files", m[1] ?? "")) as fontkit.Font & Inside
    decompress(file)
    const scale = 1000 / file.unitsPerEm
    const has = new Set(file.characterSet)
    for (const cp of rangePoints(m[2] ?? "")) {
      if (has.has(cp) && !widths.has(cp)) widths.set(cp, Math.round(advance(file, cp) * scale))
    }
  }
  measured.set(key, widths)
  return widths
}

// 字体ごとの、外す字: 前の字体のどれかが違う幅で持つ字
function conflicts(weight: number): Map<FontName, Set<number>> {
  const out = new Map<FontName, Set<number>>()
  FONTS.forEach((font, i) => {
    const before = FONTS.slice(0, i).map(f => fontWidths(f, weight))
    const drop = new Set<number>()
    for (const [cp, width] of fontWidths(font, weight)) {
      if (before.some(b => b.has(cp) && b.get(cp) !== width)) drop.add(cp)
    }
    out.set(font, drop)
  })
  return out
}

// 字ごとの幅を、続く字が同じ幅の並び [最初の字, 字の数, 幅] にまとめる。字は、それを描く字体の幅（前の字体が先）
function runs(weight: number): number[] {
  const widths = new Map<number, number>()
  for (const font of FONTS)
    for (const [cp, width] of fontWidths(font, weight)) if (!widths.has(cp)) widths.set(cp, width)
  const runs: { start: number; count: number; width: number }[] = []
  for (const cp of [...widths.keys()].sort((a, b) => a - b)) {
    const width = widths.get(cp) as number
    const last = runs.at(-1)
    if (last && last.start + last.count === cp && last.width === width) last.count += 1
    else runs.push({ start: cp, count: 1, width })
  }
  return runs.flatMap(r => [r.start, r.count, r.width])
}

function widths(file: string) {
  const versions = FONTS.map(
    f => `@fontsource/${f} ${JSON.parse(readFileSync(join(packageOf(f), "package.json"), "utf8")).version}`,
  )
  const tables = WEIGHTS.map(w => `  ${w}: [${runs(w).join(",")}],`).join("\n")
  writeFileSync(
    file,
    `// 作ったもの（bun scripts/fonts.ts widths）。手で直さない。
// ページの字の幅（${versions.join("・")}）。太さごとに、続く字が同じ幅の並び [最初の字, 字の数, 幅] を並べる（1 em を 1000 にした値）
export const PAGE_FONT_WIDTHS: Readonly<Record<400 | 700, readonly number[]>> = {
${tables}
}
`,
  )
}

// 置いた @font-face（太さ・ファイル・unicode-range）ごとに、受け持つ字の幅を表と比べる
async function check(dir: string) {
  const { PAGE_FONT_WIDTHS } = await import(join(process.cwd(), TABLE))
  const css = readFileSync(join(dir, "page-fonts.css"), "utf8")
  const wrong: string[] = []
  const all = css.match(/@font-face/g)?.length ?? 0
  const matched = [
    ...css.matchAll(/font-weight: (\d+);\s*src: url\(\.\/files\/([^)]+\.woff2)\)[^}]*unicode-range:([^;]*);/g),
  ]
  if (matched.length === 0 || matched.length !== all) wrong.push(`read ${matched.length} of ${all} @font-face`)
  for (const m of matched) {
    const weight = Number(m[1]) as 400 | 700
    const table = new Map<number, number>()
    const runs: readonly number[] = PAGE_FONT_WIDTHS[weight]
    for (let i = 0; i < runs.length; i += 3) {
      for (let k = 0; k < (runs[i + 1] as number); k++) table.set((runs[i] as number) + k, runs[i + 2] as number)
    }
    const file = fontkit.openSync(join(dir, "files", m[2] ?? "")) as fontkit.Font & Inside
    const data = decompress(file)
    if (!data || fixSymbolWidths(file, data, symbols(rangePoints(m[3] ?? "")))) wrong.push(`${m[2]}: locl`)
    const scale = 1000 / file.unitsPerEm
    const has = new Set(file.characterSet)
    for (const cp of rangePoints(m[3] ?? "")) {
      if (!has.has(cp)) continue
      const width = Math.round(advance(file, cp) * scale)
      if (table.get(cp) !== width) wrong.push(`${m[2]} U+${cp.toString(16)}: ${width} (table ${table.get(cp)})`)
    }
  }
  // 字体の間で幅の違う字（日本語の字体と、簡体字・繁体字の字体とで違う）は、簡体字・繁体字の字体が受け持たない（太さごとに）
  for (const weight of WEIGHTS) {
    for (const cp of [0x201c, 0x201d, 0x2018, 0x2019, 0xb7, 0x2022]) {
      const owners = matched
        .filter(m => Number(m[1]) === weight && rangePoints(m[3] ?? "").includes(cp))
        .map(m => /^noto-sans-([a-z]+)-/.exec(m[2] ?? "")?.[1])
      if (!owners.includes("jp") || owners.some(o => o === "sc" || o === "tc")) {
        wrong.push(`U+${cp.toString(16)} ${weight}: ${owners.join(",")}`)
      }
    }
  }
  if (wrong.length) {
    console.error(wrong.slice(0, 20).join("\n"))
    process.exit(1)
  }
}

if (import.meta.main) {
  const [mode, dir] = process.argv.slice(2)
  if (mode === "copy" && dir) copy(dir)
  else if (mode === "widths") widths(dir ?? TABLE)
  else if (mode === "check" && dir) await check(dir)
  else {
    console.error("usage: bun scripts/fonts.ts copy <dir> | widths [<file>] | check <dir>")
    process.exit(2)
  }
}
