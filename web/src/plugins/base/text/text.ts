// 文字の幅と折り返し: 幅はフォントのデータの表（page-font-widths.ts）を足し合わせて出し、ブラウザには測らせない。
// 折り返しもここで決め、画面は行ごとに分けて描く（ブラウザには折り返させない）。どこで計算しても同じ行になる

import { emojiGlyph, graphemes, zeroWidth } from "./graphemes"
import { PAGE_FONT_WIDTHS } from "./page-font-widths"

export type Weight = 400 | 700

// 字の大きさ（px）と太さ
export interface Font {
  size: number
  weight: Weight
}

// 表に無い字の幅（1 em を 1000 にした値）。前の字に付く符号は 0、全角の範囲の字は 1 em、ほかは半分
const missing = (cp: number) => (zeroWidth(cp) ? 0 : cp >= 0x1100 ? 1000 : 500)

// 表を、二分探索できる形（並びの最初の字・最後の字・幅）に開いたもの。太さごとに初めて使うときに作る
const opened = new Map<Weight, { start: Int32Array; end: Int32Array; width: Int32Array }>()

function tableOf(weight: Weight) {
  const have = opened.get(weight)
  if (have) return have
  const runs = PAGE_FONT_WIDTHS[weight]
  const n = runs.length / 3
  const t = { start: new Int32Array(n), end: new Int32Array(n), width: new Int32Array(n) }
  for (let i = 0; i < n; i++) {
    t.start[i] = runs[i * 3] as number
    t.end[i] = (runs[i * 3] as number) + (runs[i * 3 + 1] as number) - 1
    t.width[i] = runs[i * 3 + 2] as number
  }
  opened.set(weight, t)
  return t
}

// 1 字の幅（1 em を 1000 にした値）
function units(cp: number, weight: Weight): number {
  const t = tableOf(weight)
  let lo = 0
  let hi = t.start.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cp < (t.start[mid] as number)) hi = mid - 1
    else if (cp > (t.end[mid] as number)) lo = mid + 1
    else return t.width[mid] as number
  }
  return missing(cp)
}

// 見た目の 1 字の幅（1 em を 1000 にした値）。絵で描く字は、どの絵柄でも 1 em。ほかは符号ごとの幅を足す。
// 印や字母を分けて書いた字は、合成した字（NFC）の幅で測る（Ứ のように、本体の字と幅の違う字がある）。
// ブラウザは、分けて書いた Ơ などを端末の字体で描くことがあり、そのときは描いた幅が少し違う
function glyphUnits(g: string, weight: Weight): number {
  if (emojiGlyph(g)) return 1000
  let sum = 0
  for (const ch of g.length > 1 ? g.normalize("NFC") : g) sum += units(ch.codePointAt(0) as number, weight)
  return sum
}

// 文字列の幅（px）
export function textWidth(text: string, font: Font): number {
  let sum = 0
  for (const g of graphemes(text)) sum += glyphUnits(g, font.weight)
  return (sum * font.size) / 1000
}

// 行の頭に置かない字（句読点・閉じ括弧・小書きの仮名・長音など）と、行の終わりに置かない字（開き括弧）
const NO_START = new Set(
  "、。，．・：；？！‼⁇⁈⁉ー～…‥〜」』）］｝〉》】〕〙〗”’゛゜ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ々〻,.!?:;)]}%",
)
const NO_END = new Set("「『（［｛〈《【〔〘〖“‘([{")

// 折り返しの単位: 英数字の続き（語）は切らずに 1 つ、空白は 1 字ずつ、ほかの字（和文など）は 1 字ずつ
export const WORD = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Nd}'’\-_/@#$&*+=<>^`|~"]/u

// 字の並びの、始めと終わり（終わりは含まない）
export type Span = readonly [number, number]

function unitsOf(chars: readonly string[]): Span[] {
  const out: Span[] = []
  let word = -1
  chars.forEach((ch, i) => {
    if (WORD.test(ch)) {
      if (word < 0) word = i
      return
    }
    if (word >= 0) out.push([word, i])
    word = -1
    out.push([i, i + 1])
  })
  if (word >= 0) out.push([word, chars.length])
  return out
}

// 単位の間で折り返してよいか（前の単位の終わりの字と、次の単位の頭の字で決める）
function canBreak(last: string, first: string): boolean {
  return !NO_END.has(last) && !NO_START.has(first)
}

const trimEnd = (s: string) => s.replace(/ +$/, "")

// 幅を足し合わせたときの小数の誤差で、ちょうど収まる行をはみ出しにしないための遊び（px）
export const SLACK = 0.001

// 見た目の 1 字（graphemes で割った物）の幅（px）
export const charWidth = (ch: string, font: Font) => (glyphUnits(ch, font.weight) * font.size) / 1000

// 1 段落の字 chars（字ごとの幅 widths）を幅 width（px）の行に分け、行ごとの字の範囲を返す。行の終わりの空白は数えずに落とし、
// 折り返した行の頭の空白も落とす。禁則に合う切れ目が無いか、禁則で次の行へ送ると次の行に収まらなければ、禁則を見ずに折る。1 行に収まらない語は字で切る
export function breakParagraph(chars: readonly string[], widths: readonly number[], width: number): Span[] {
  const sum = (from: number, to: number) => {
    let w = 0
    for (let i = from; i < to; i++) w += widths[i] as number
    return w
  }
  const lines: Span[] = []
  let line: Span[] = [] // 今の行の単位
  let lineWidth = 0
  let at0 = 0 // 今の行の頭の字（行に単位が無いときの範囲に使う）
  const spanOf = (units: readonly Span[], fallback: number): Span => {
    const first = units[0]
    const last = units.at(-1)
    if (!first || !last) return [fallback, fallback]
    let end = last[1]
    while (end > first[0] && chars[end - 1] === " ") end--
    return [first[0], end]
  }
  const breakAt = (at: number) => {
    lines.push(spanOf(line.slice(0, at), at0))
    line = line.slice(at)
    while (line[0] && chars[line[0][0]] === " ") line.shift()
    at0 = line[0]?.[0] ?? at0
    lineWidth = line.reduce((w, u) => w + sum(u[0], u[1]), 0)
  }
  const add = (unit: Span, w: number) => {
    if (line.length === 0) at0 = unit[0]
    line.push(unit)
    lineWidth += w
  }
  const lastOf = (u: Span) => chars[u[1] - 1] as string
  const firstOf = (u: Span) => chars[u[0]] as string
  for (const unit of unitsOf(chars)) {
    const w = sum(unit[0], unit[1])
    if (chars[unit[0]] === " ") {
      if (line.length > 0 || lines.length === 0) add(unit, w)
      continue
    }
    if (lineWidth + w <= width + SLACK) {
      add(unit, w)
      continue
    }
    if (line.length > 0) {
      let at = line.length
      while (at > 0 && !canBreak(lastOf(line[at - 1] as Span), firstOf(at === line.length ? unit : (line[at] as Span))))
        at--
      const carried = at > 0 ? line.slice(at).reduce((s, u) => s + sum(u[0], u[1]), 0) : Infinity
      breakAt(at > 0 && carried + w <= width + SLACK ? at : line.length)
    }
    if (lineWidth + w <= width + SLACK || unit[1] - unit[0] === 1) {
      add(unit, w)
      continue
    }
    for (let i = unit[0]; i < unit[1]; i++) {
      const cw = widths[i] as number
      if (lineWidth + cw > width + SLACK && line.length > 0) breakAt(line.length)
      add([i, i + 1], cw)
    }
  }
  lines.push(spanOf(line, at0))
  return lines
}

// 文を幅 width（px）の行に分ける。改行はそのまま行を分ける
export function wrap(text: string, width: number, font: Font): string[] {
  return text.split("\n").flatMap(p => {
    const chars = graphemes(p)
    const widths = chars.map(ch => charWidth(ch, font))
    return breakParagraph(chars, widths, width).map(([a, b]) => chars.slice(a, b).join(""))
  })
}

export const ELLIPSIS = "…"

// 文を max 字までにする（改行は空白にし、超えたら max 字で切って … を足す。字は見た目の 1 字で数える）
export function clampChars(text: string, max: number): string {
  const chars = graphemes(text.replace(/\s*\n\s*/g, " ").trim())
  return chars.length <= max ? chars.join("") : trimEnd(chars.slice(0, max).join("")) + ELLIPSIS
}

// 行を max 行までにする。超えたら最後の行を、… を足して幅 width に収まるまで縮める
export function clampLines(lines: readonly string[], max: number, width: number, font: Font): string[] {
  if (lines.length <= max) return [...lines]
  const kept = lines.slice(0, max)
  const chars = graphemes(kept[max - 1] as string)
  while (chars.length > 0 && textWidth(chars.join("") + ELLIPSIS, font) > width + SLACK) chars.pop()
  kept[max - 1] = trimEnd(chars.join("")) + ELLIPSIS
  return kept
}
