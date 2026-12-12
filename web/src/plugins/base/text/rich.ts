// 文字の装飾: 本文の文字列の中に書く Markdown の一部。**太字** と、==マーカー== と、{色:文字}（色は文字の色の id。base の色は名前だけで書ける: {warn:注意}）。
// 対にならない記号・閉じていない記号は、ただの文字。色の id が機能台帳に無くても記号は外し、色を付けずに描く（プラグインを外しても文字は読める）。
// 色の中に色は入れられない（中の { はただの文字）。太字・マーカー・色は重ねられる。記号は段落（改行まで）の中でだけ対にする。
// 記号の字（* = { } と \）の前に \ を置くと、その字はただの文字（\ は描かない）。ほかの字の前の \ はただの文字。
// 行頭の点・番号を読む項目（marks が rich-heads）では、段落の頭の「- 」を点（•）、「1. 」（数字とピリオドと空白）を番号（書いたままの 1.）にし、
// 折り返した行は字の頭をそろえる。点・番号の記号はただの字に数えない。頭の「\- 」「1\. 」の \ は、その記号をただの字にする（\ は描かない）。
// 太字の字は太字の幅で測って折り返す（text.ts）。HTML としては描かず、描く側が区切り（Run）ごとに文字として描く
import { splitId } from "../../../core/names"
import { kit } from "../kit"
import { graphemes } from "./graphemes"
import { breakParagraph, charWidth, ELLIPSIS, type Font, SLACK } from "./text"

// 同じ装飾の続き。color は文字の色の id（無ければ null）
export interface Run {
  text: string
  bold: boolean
  marker: boolean
  color: string | null
}
// 文字の項目が読む装飾: rich は太字・マーカー・色、rich-heads はそれに加えて行頭の点・番号（何行も書ける本文が読む）
export type RichMarks = "rich" | "rich-heads"

// 行の頭: plain は印の無い行。item は行頭の点・番号の段落の 1 行目で、mark（描く印）を字の前の列に描く。
// hang はその段落の折り返した続きの行で、印は描かず、字の頭を item の字の頭にそろえる
export type LineHead = { kind: "plain" } | { kind: "item"; mark: string } | { kind: "hang"; mark: string }
export const PLAIN_HEAD: LineHead = { kind: "plain" }
// 行の終わり: joined は幅で折り（手の改行でない）、次の行がこの行の字に空白を挟まずに続く。apart はそれ以外（段落の終わり・空白で折った所・次の行を出さない行）
export type LineEnd = "joined" | "apart"
// 装飾した 1 行: 行の頭と、同じ装飾の続きの並びと、行の終わり
export interface RichLine {
  readonly head: LineHead
  readonly runs: readonly Run[]
  readonly end: LineEnd
}
const plainLine = (runs: readonly Run[]): RichLine => ({ head: PLAIN_HEAD, runs, end: "apart" })
// 字の無い行
export const EMPTY_LINE: RichLine = plainLine([])

// 本文に書いた色の名前を、文字の色の id にする（頭の無い名前は base の色）
export const textColorId = (ref: string): string => (ref.startsWith("@") ? ref : kit.name(ref))
// 文字の色の id を、本文に書く名前にする（base の色は名前だけ）
export const textColorRef = (id: string): string => {
  const { name } = splitId(id)
  return kit.name(name) === id ? name : id
}

// 1 行の入力Formで改行の所に出す印（RichInput の newlineMarks。入力Formの幅を測る側も使う）
export const NEWLINE_MARK = "↵"

// 前に \ を置くとただの文字になる字
const ESCAPED = "*={}\\"

// 段落の頭の点・番号と、記号をただの字にする書き方（数字は 9 桁まで）
const BULLET_HEAD = /^- /
const NUMBER_HEAD = /^(\d{1,9})\. /
const ESCAPED_BULLET_HEAD = /^\\- /
const ESCAPED_NUMBER_HEAD = /^(\d{1,9})\\\. /
const BULLET_MARK = "•"

const COLOR_OPEN = /^\{((?:@[a-z0-9-]+\/[a-z0-9-]+:)?[a-z][a-z0-9-]*):/

// 段落の字ごとの装飾
interface Styled {
  head: LineHead // 段落の頭（plain か item）
  chars: string[]
  bold: boolean[]
  marker: boolean[]
  color: (string | null)[]
  at?: number[] // 字ごとの、段落の中の字（書記素）の番号（richEdits だけが読む）
}

interface Mark {
  at: number // 字の位置
  len: number // 記号の字数
  kind: "head" | "bold" | "marker" | "open" | "close" | "escape"
  color?: string
}

// 段落の頭: 点・番号の記号（head）か、記号をただの字にする \（escape）と、そのあと装飾の記号を探し始める字の位置
function headOf(text: string, marks: RichMarks): { head: LineHead; mark: Mark | null; from: number } {
  if (marks === "rich-heads") {
    const number = NUMBER_HEAD.exec(text)
    if (BULLET_HEAD.test(text))
      return { head: { kind: "item", mark: BULLET_MARK }, mark: { at: 0, len: 2, kind: "head" }, from: 2 }
    if (number) {
      const len = (number[1] as string).length
      return {
        head: { kind: "item", mark: `${number[1]}.` },
        mark: { at: 0, len: len + 2, kind: "head" },
        from: len + 2,
      }
    }
    const escapedNumber = ESCAPED_NUMBER_HEAD.exec(text)
    if (ESCAPED_BULLET_HEAD.test(text)) return { head: PLAIN_HEAD, mark: { at: 0, len: 1, kind: "escape" }, from: 2 }
    if (escapedNumber) {
      const at = (escapedNumber[1] as string).length
      return { head: PLAIN_HEAD, mark: { at, len: 1, kind: "escape" }, from: at + 2 }
    }
  }
  return { head: PLAIN_HEAD, mark: null, from: 0 }
}

function parseParagraph(text: string, kinds: RichMarks): Styled {
  const src = graphemes(text)
  const lead = headOf(text, kinds)
  const marks: Mark[] = lead.mark ? [lead.mark] : []
  for (let i = lead.from; i < src.length; i++) {
    const ch = src[i]
    if (ch === "\\" && ESCAPED.includes(src[i + 1] ?? "")) {
      marks.push({ at: i, len: 1, kind: "escape" })
      i++
    } else if (ch === "*" && src[i + 1] === "*") {
      marks.push({ at: i, len: 2, kind: "bold" })
      i++
    } else if (ch === "=" && src[i + 1] === "=") {
      marks.push({ at: i, len: 2, kind: "marker" })
      i++
    } else if (ch === "{") {
      const m = COLOR_OPEN.exec(src.slice(i, i + 80).join(""))
      if (m) {
        marks.push({ at: i, len: m[0].length, kind: "open", color: textColorId(m[1] as string) })
        i += m[0].length - 1
      }
    } else if (ch === "}") marks.push({ at: i, len: 1, kind: "close" })
  }
  // 対になる記号だけを残す: 太字とマーカーは前から 2 つずつ、色は開いたあとの最初の閉じ
  const kept = new Set<Mark>(marks.filter(m => m.kind === "escape" || m.kind === "head"))
  for (const kind of ["bold", "marker"] as const) {
    const pairs = marks.filter(m => m.kind === kind)
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      kept.add(pairs[i] as Mark)
      kept.add(pairs[i + 1] as Mark)
    }
  }
  let open: Mark | null = null
  for (const m of marks) {
    if (m.kind === "open" && !open) open = m
    else if (m.kind === "close" && open) {
      kept.add(open)
      kept.add(m)
      open = null
    }
  }
  const out: Styled = { head: lead.head, chars: [], bold: [], marker: [], color: [], at: [] }
  const byAt = new Map([...kept].map(m => [m.at, m]))
  let bold = false
  let marker = false
  let color: string | null = null
  for (let i = 0; i < src.length; i++) {
    const m = byAt.get(i)
    if (m) {
      if (m.kind === "bold") bold = !bold
      else if (m.kind === "marker") marker = !marker
      else if (m.kind === "escape") continue
      else if (m.kind === "head") {
        i += m.len - 1
        continue
      } else color = m.kind === "open" ? (m.color ?? null) : null
      i += m.len - 1
      continue
    }
    out.chars.push(src[i] as string)
    out.bold.push(bold)
    out.marker.push(marker)
    out.color.push(color)
    out.at?.push(i)
  }
  return out
}

// 字の範囲を、同じ装飾の続きに分ける
function runsOf(s: Styled, from: number, to: number): Run[] {
  const runs: Run[] = []
  for (let i = from; i < to; i++) {
    const last = runs.at(-1)
    const bold = s.bold[i] as boolean
    const marker = s.marker[i] as boolean
    const color = s.color[i] ?? null
    if (last && last.bold === bold && last.marker === marker && last.color === color) last.text += s.chars[i]
    else runs.push({ text: s.chars[i] as string, bold, marker, color })
  }
  return runs
}

const fontOf = (font: Font, bold: boolean): Font => (bold ? { ...font, weight: 700 } : font)

// 本文を、装飾の区切りの並びにする（折り返さない。改行ごとに 1 行。点・番号の段落は item の行）
export function parseRich(text: string, marks: RichMarks): RichLine[] {
  return text.split("\n").map(p => {
    const s = parseParagraph(p, marks)
    return { head: s.head, runs: runsOf(s, 0, s.chars.length), end: "apart" }
  })
}

// 本文を幅 width（px）の行に分ける（太字は太字の幅で測る。改行はそのまま行を分ける）。点・番号の段落は、印の列の幅を除いた幅で折り返し、
// 1 行目を item、続きを hang の行にする
export function wrapRich(text: string, width: number, font: Font, marks: RichMarks): RichLine[] {
  return text.split("\n").flatMap(p => {
    const s = parseParagraph(p, marks)
    const widths = s.chars.map((ch, i) => charWidth(ch, fontOf(font, s.bold[i] as boolean)))
    const room = Math.max(1, width - headWidth(s.head, font))
    const spans = breakParagraph(s.chars, widths, room)
    return spans.map(([a, b], n): RichLine => {
      const head: LineHead = s.head.kind === "item" && n > 0 ? { kind: "hang", mark: s.head.mark } : s.head
      return { head, runs: runsOf(s, a, b), end: spans[n + 1]?.[0] === b && b > a ? "joined" : "apart" }
    })
  })
}

// 本文の段落を空白でつないだ 1 つの並びにする（記号は改行までの中でだけ対にする）。点・番号の段落は、印と空白を字の前に並べる
function joinParagraphs(text: string, marks: RichMarks): Styled {
  const s: Styled = { head: PLAIN_HEAD, chars: [], bold: [], marker: [], color: [] }
  const push = (ch: string) => {
    s.chars.push(ch)
    s.bold.push(false)
    s.marker.push(false)
    s.color.push(null)
  }
  text.split("\n").forEach((p, i) => {
    const one = parseParagraph(p, marks)
    if (i > 0) push(" ")
    if (one.head.kind !== "plain") for (const ch of graphemes(`${one.head.mark} `)) push(ch)
    s.chars.push(...one.chars)
    s.bold.push(...one.bold)
    s.marker.push(...one.marker)
    s.color.push(...one.color)
  })
  return s
}

// 本文の改行を空白にしてつないだ 1 行（幅で切らない。点・番号は印を字の前に並べる）
export function joinedRich(text: string, marks: RichMarks): RichLine {
  const s = joinParagraphs(text, marks)
  return plainLine(runsOf(s, 0, s.chars.length))
}

// 本文を幅 width（px）の 1 行にした物（改行は空白にしてつなぐ。収まらない分は … で切る）と、… で切ったか
export function oneLineRichTruncated(
  text: string,
  width: number,
  font: Font,
  marks: RichMarks,
): { line: RichLine; truncated: boolean } {
  const s = joinParagraphs(text, marks)
  const widths = s.chars.map((ch, i) => charWidth(ch, fontOf(font, s.bold[i] as boolean)))
  const lines = breakParagraph(s.chars, widths, width).map(([a, b]) => plainLine(runsOf(s, a, b)))
  return { line: clampRich(lines, 1, width, font)[0] ?? plainLine([]), truncated: lines.length > 1 }
}

const runWidth = (r: Run, font: Font) => graphemes(r.text).reduce((w, ch) => w + charWidth(ch, fontOf(font, r.bold)), 0)

// 行の頭の印の列の幅（px。印と空白 1 つ分。印の無い行は 0）
export const headWidth = (head: LineHead, font: Font): number =>
  head.kind === "plain" ? 0 : graphemes(`${head.mark} `).reduce((w, ch) => w + charWidth(ch, font), 0)

// 1 行の幅（px。行の頭の印の列を含む。太字は太字の幅）
export const richWidth = (line: Pick<RichLine, "head" | "runs">, font: Font) =>
  line.runs.reduce((w, r) => w + runWidth(r, font), headWidth(line.head, font))

// 行を max 行までにする。超えたら最後の行を、… を足して幅 width に収まるまで縮める（… は最後に残った字の装飾）
export function clampRich(lines: readonly RichLine[], max: number, width: number, font: Font): RichLine[] {
  if (lines.length <= max) return [...lines]
  const kept = lines.slice(0, max)
  const cut = kept[max - 1] as RichLine
  const runs = cut.runs.map(r => ({ ...r }))
  const room = width - headWidth(cut.head, font)
  const styleOf = () => runs.at(-1) ?? { text: "", bold: false, marker: false, color: null }
  const total = () => runs.reduce((w, r) => w + runWidth(r, font), 0)
  const ellipsis = () => charWidth(ELLIPSIS, fontOf(font, styleOf().bold))
  const pop = () => {
    const last = runs.at(-1)
    if (!last) return
    last.text = graphemes(last.text).slice(0, -1).join("")
    if (last.text === "") runs.pop()
  }
  while (runs.length > 0 && total() + ellipsis() > room + SLACK) pop()
  while (runs.length > 0 && styleOf().text.endsWith(" ")) {
    const last = styleOf() as Run
    last.text = last.text.replace(/ +$/, "")
    if (last.text === "") runs.pop()
  }
  const last = styleOf()
  if (runs.length > 0) (runs.at(-1) as Run).text += ELLIPSIS
  else runs.push({ text: ELLIPSIS, bold: last.bold, marker: last.marker, color: last.color })
  kept[max - 1] = { head: cut.head, runs, end: "apart" }
  return kept
}

// 区切りの並びの文字だけ（記号を外したもの）
export const plainOf = (line: RichLine) => line.runs.map(r => r.text).join("")

// 本文から装飾を外した、ただの文字（改行は残す）
export const plainText = (text: string, marks: RichMarks): string => parseRich(text, marks).map(plainOf).join("\n")

// 区切りの並びを、本文の文字列に戻す（parseRich の逆。読み直すと同じ区切りになる）。太字の記号を外に、マーカーの記号をその中に、色の記号を中に書き、
// 記号と読まれる字の前に \ を置く（読み直して記号にならない字には置かない）
// 点・番号を読む項目（marks が rich-heads）では、item の行の頭に点・番号の記号を書き、ほかの行の頭の点・番号に読める字の前に \ を置く
export function stringifyRich(lines: readonly RichLine[], marks: RichMarks): string {
  return lines.map(line => headSource(line.head) + guardedHead(stringifyLine(line), line.head, marks)).join("\n")
}

// item の行の頭に書く記号（点は「- 」、番号は書いた番号と「. 」）
const headSource = (head: LineHead): string =>
  head.kind !== "item" ? "" : head.mark === BULLET_MARK ? "- " : `${head.mark} `

// 印の無い行の字が点・番号の記号に読めるなら、記号をただの字にする \ を置く
function guardedHead(text: string, head: LineHead, marks: RichMarks): string {
  if (marks !== "rich-heads" || head.kind === "item") return text
  const at = headEscapeAt(text)
  return at < 0 ? text : `${text.slice(0, at)}\\${text.slice(at)}`
}

// 字 text の頭が点・番号の記号に読めるとき、それをただの字にする \ を置く位置（読めなければ -1）
export function headEscapeAt(text: string): number {
  if (BULLET_HEAD.test(text)) return 0
  const number = NUMBER_HEAD.exec(text)
  return number ? (number[1] as string).length : -1
}

// 字 text の頭にある、点・番号の記号（head。その字数 len）か、記号をただの字にする \（escape。その位置 at）。
// 見たまま書く入力Form は、点・番号を読む本文（rich-heads）の頭の記号を字のまま見せ、本文に戻すときにこれで読み分ける
export type SourceHead =
  | { kind: "head"; head: LineHead; len: number }
  | { kind: "escape"; at: number }
  | { kind: "none" }
export function sourceHeadOf(text: string): SourceHead {
  const lead = headOf(text, "rich-heads")
  if (lead.mark?.kind === "head") return { kind: "head", head: lead.head, len: lead.mark.len }
  if (lead.mark?.kind === "escape") return { kind: "escape", at: lead.mark.at }
  return { kind: "none" }
}

// item の行の頭の記号の字（点は「- 」、番号は書いた番号と「. 」。ほかの行は空）
export const headSourceOf = (head: LineHead): string => headSource(head)

function stringifyLine(line: RichLine): string {
  // 同じ装飾の続きをまとめる（隣の区切りとの間には、いつも記号が入る）
  const runs: Run[] = []
  for (const r of line.runs) {
    const last = runs.at(-1)
    if (r.text === "") continue
    if (last && last.bold === r.bold && last.marker === r.marker && last.color === r.color) last.text += r.text
    else runs.push({ ...r })
  }
  let out = ""
  for (let i = 0; i < runs.length; ) {
    const bold = (runs[i] as Run).bold
    let inBold = ""
    while (i < runs.length && (runs[i] as Run).bold === bold) {
      const marker = (runs[i] as Run).marker
      let inMarker = ""
      for (; i < runs.length && (runs[i] as Run).bold === bold && (runs[i] as Run).marker === marker; i++) {
        const r = runs[i] as Run
        inMarker += r.color === null ? escaped(r.text, false) : `{${textColorRef(r.color)}:${escaped(r.text, true)}}`
      }
      inBold += marker ? `==${inMarker}==` : inMarker
    }
    out += bold ? `**${inBold}**` : inBold
  }
  return out
}

// 区切りの字に \ を置く: \ は記号の字の前と区切りの終わり、* と = は隣が同じ字か区切りの端、{ は色の記号の始まりに読めるとき、} は色の中
function escaped(text: string, colored: boolean): string {
  const src = graphemes(text)
  return src
    .map((ch, k) => {
      const prev = src[k - 1]
      const next = src[k + 1]
      const marked =
        (ch === "\\" && (next === undefined || ESCAPED.includes(next))) ||
        ((ch === "*" || ch === "=") && (prev === undefined || next === undefined || prev === ch || next === ch)) ||
        (ch === "{" && COLOR_OPEN.test(src.slice(k, k + 80).join(""))) ||
        (ch === "}" && colored)
      return marked ? `\\${ch}` : ch
    })
    .join("")
}

// 本文 text の装飾を外した字（plainText）の中の替え方 edits（[start, end) を text に。重ならず頭の順。位置は UTF-16）を、本文の中の替え方にする。
// 当たりの字の間に記号があれば（装飾の記号をまたげば）none。替える字の記号の字（* = { } と \）は、前に \ を置いてただの字にする
export function richEdits(
  text: string,
  edits: readonly { start: number; end: number; text: string }[],
  marks: RichMarks,
): { start: number; end: number; text: string }[] | "none" {
  // 外した字の書記素ごとの、外した字の中の頭（UTF-16）と、本文の中の頭と終わり（UTF-16）
  const plainStarts: number[] = []
  const srcStarts: number[] = []
  const srcEnds: number[] = []
  let plain = 0
  let base = 0
  for (const paragraph of text.split("\n")) {
    const src = graphemes(paragraph)
    const offsets = [0]
    for (const g of src) offsets.push((offsets.at(-1) as number) + g.length)
    const s = parseParagraph(paragraph, marks)
    s.chars.forEach((ch, k) => {
      const i = s.at?.[k] as number
      plainStarts.push(plain)
      srcStarts.push(base + (offsets[i] as number))
      srcEnds.push(base + (offsets[i + 1] as number))
      plain += ch.length
    })
    // 改行は、外した字にも本文にも 1 字
    plainStarts.push(plain)
    srcStarts.push(base + paragraph.length)
    srcEnds.push(base + paragraph.length + 1)
    plain += 1
    base += paragraph.length + 1
  }
  const escaped = (t: string) => t.replace(/[*={}\\]/g, "\\$&")
  const out: { start: number; end: number; text: string }[] = []
  for (const e of edits) {
    const first = plainStarts.indexOf(e.start)
    const last = plainStarts.indexOf(e.end) - 1
    if (first === -1 || last < first) return "none"
    for (let g = first; g < last; g++) if (srcEnds[g] !== srcStarts[g + 1]) return "none"
    out.push({ start: srcStarts[first] as number, end: srcEnds[last] as number, text: escaped(e.text) })
  }
  return out
}
