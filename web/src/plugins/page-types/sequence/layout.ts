// シーケンス図の並べ方: ライフラインとシーケンスステップの並びから、紙の上の名前の箱・縦の線・矢印・囲み・補足・処理バーの位置を決める（データに位置は持たない）。
// 列の間隔は、名前の箱と、間を通る矢印の字と、2 本にまたがる補足の字が入る幅にする。離れた 2 本の間の字は、足りない分を間の列に同じだけ配る。紙の幅に入らなければ、
// 字を折り返す幅を段ごとに狭めて入る所を探す（TEXT_CHARS。右へ増える可変ページは狭めない）。紙の幅が余れば、全体を紙の横の真ん中に置く。
// 1 本に付けた補足は、隣の縦の線にかからない幅で折り返す。REMARK_LINES 行で収まらなければ、紙 1 枚の幅に収まる間だけ列の間隔を広げ、残りは縦に伸ばす。
// 名前の箱は、箱どうしの高さをそろえ、上に絵・下に名前の形（picture）は自分の高さのまま、下の端を箱とそろえる。
// 高さは、字の行数で決まる行を上から積む。改ページ（breaks）を渡すと、印刷区画の境目をまたぐ行を次の印刷区画へ送る（印刷のときだけ）。
// React を読まない。ビュー・ミニマップ・印刷・AI に見せる答えが、どれもこれを使う
import type { CoreCatalog, ItemPage, Rect, Size } from "../../../plugin-api"
import {
  clampRich,
  EMPTY_LINE,
  type GrowSides,
  grownArea,
  type NO_EXTENT,
  NO_GROW,
  paperSize,
  type RichLine,
  richWidth,
  type SettingReader,
  TEXT_LOOK,
  textWidth,
  wrapRich,
} from "../../base"
import { BAR_SHIFT, BAR_W, type Bar, barEdges, barsOf } from "./activation"
import { type Picture, pictureSize } from "./picture"
import { NUMBERS } from "./settings"
import {
  type Arrow,
  flatSteps,
  holdersOf,
  isArrow,
  isBlock,
  type Lifeline,
  type Sequence,
  type Step,
  sequenceOf,
} from "./steps"

export const MARGIN = 24 // 図と紙の辺の間
const NAME_FONT = TEXT_LOOK.caption
const FONT = TEXT_LOOK.body
const LINE = TEXT_LOOK.line
const FULL_WIDTH = "国" // 字の数で幅を決めるときの 1 字（全角）
const NARROWEST = 7 // いちばん狭く折り返すときの字の数
const TEXT_CHARS = [20, 16, 12, 9, NARROWEST] as const // 字を折り返す幅の候補（全角の字の数。広い順）
const NAME_CHARS = 10 // 名前の箱の、1 行の最大の字の数
const NAME_LINES = 3 // 名前の箱の最大の行の数（超えた分は … で切る）
const NAME_MIN_W = 72
const NAME_PAD_X = 12
const NAME_PAD_Y = 8
const PICTURE_PAD_X = 4 // 絵の下の名前の、左右の余白
export const ICON_W = 18
const ICON_GAP = 6
const COLUMN_GAP = 24 // 隣り合う名前の箱の間
const COLUMN_MIN = 120 // 隣り合うライフラインの間（字が短くても、これだけは空ける）
const TEXT_SIDE = 16 // 矢印の字と、両端のライフラインの間
const HEAD_GAP = 20 // 名前の箱と、最初の行の間
const ROW_GAP = 16 // 行の間
const TEXT_GAP = 4 // 字と、その下の矢印の間
export const SELF_W = 26 // 自分への矢印の、右へ出る長さ
export const SELF_H = 18 // 自分への矢印の、行きと戻りの間
const SELF_TEXT = 8 // 自分への矢印と、その字の間
const REMARK_PAD_X = 10
const REMARK_PAD_Y = 4
const REMARK_OVER = 24 // 2 本にまたがる補足が、両端のライフラインから外へ出る長さ
const REMARK_CLEAR = 10 // 1 本に付けた補足と、隣の縦の線の間
const REMARK_LINES = 3 // 1 本に付けた補足の行がこれを超えるなら、ライフラインの間を広げる
const BLOCK_SIDE = 6 // 囲みが、名前の箱より外へ出る長さ
const BLOCK_INSET = 10 // 中の囲みを内へ寄せる長さ
export const TAG_H = 22 // 囲みの種類の札の高さ
export const TAG_W = 88 // 囲みの種類の札のために、見出しの頭に空ける幅
const SECTION_PAD = 8 // 区切りの見出しの字と、囲みの左右の辺の間
const BLOCK_PAD = 8 // 囲みの見出しと中の行の間、中の行と囲みの下の辺の間
const TAIL = 16 // 最後の行から、縦の線の下の端まで

export interface LaidHead extends Rect {
  id: string
  cx: number // 縦の線の位置
  lines: RichLine[]
  text: Rect // 名前を書く所
  picture?: { of: Picture; rect: Rect } // 箱の代わりに描く絵
  truncated: boolean // 名前が … で切れているか
  icon?: string
  color?: string
}
export interface LaidArrow {
  kind: Arrow["kind"]
  id: string
  self: boolean
  x1: number // 出る所
  x2: number // 矢じりの先
  y: number // 線の高さ（自分への矢印は、行きの線）
  text: Rect
  lines: RichLine[]
}
interface LaidRemark extends Rect {
  id: string
  lines: RichLine[]
}
interface LaidSection extends Rect {
  id: string // 区切りの id（くり返し・条件は、囲みの id）
  headH: number // 見出しの高さ
  text: Rect // 見出しの字を書く所
  lines: RichLine[]
}
interface LaidBlock extends Rect {
  id: string
  kind: "loop" | "opt" | "alt"
  sections: LaidSection[] // 上から順（くり返し・条件は 1 つ）
}
// シーケンスステップを入れられる所（並び into の index 番目。線を引く高さ y）
export interface Slot {
  into?: string
  index: number
  y: number
}
// どのシーケンスステップの高さの範囲か（囲みは、見出しから下の辺まで）
interface Row {
  id: string
  top: number
  bottom: number
}

export interface SequenceLayout {
  heads: LaidHead[]
  bottom: number // 縦の線の下の端
  arrows: LaidArrow[]
  remarks: LaidRemark[]
  blocks: LaidBlock[]
  bars: Bar[]
  rows: Row[]
  slots: Slot[]
  repeats: number[] // 名前の箱をもう一度描く高さ（改ページのとき、2 つ目からの印刷区画ごと）
  overflow: "none" | "width" | "height" // 紙に入らない向き（可変ページはいつも none）
  extent: Rect
}

const shownLines = (lines: RichLine[]) => (lines.length > 0 ? lines : [EMPTY_LINE])
const wrapped = (caption: string, width: number, font: typeof FONT | typeof NAME_FONT = FONT) => {
  const lines = shownLines(wrapRich(caption, width, font, "rich"))
  return { lines, w: Math.ceil(Math.max(...lines.map(l => richWidth(l, font)))), h: lines.length * LINE }
}
const charsWidth = (chars: number, font: typeof FONT | typeof NAME_FONT = FONT) =>
  textWidth(FULL_WIDTH.repeat(chars), font)

function headSize(
  l: Lifeline,
  sizeOf: LayoutOptions["pictureSize"],
): { w: number; h: number; lines: RichLine[]; truncated: boolean; picture?: { of: Picture; size: Size } } {
  const width = charsWidth(NAME_CHARS, NAME_FONT)
  const t = wrapped(l.caption, width, NAME_FONT)
  const lines = clampRich(t.lines, NAME_LINES, width, NAME_FONT)
  const w = Math.ceil(Math.max(...lines.map(line => richWidth(line, NAME_FONT))))
  const truncated = t.lines.length > lines.length
  if (l.picture) {
    const size = sizeOf(l.picture)
    return {
      w: Math.max(size.w, w + PICTURE_PAD_X * 2),
      h: size.h + lines.length * LINE,
      lines,
      truncated,
      picture: { of: l.picture, size },
    }
  }
  const icon = l.icon === undefined ? 0 : ICON_W + ICON_GAP
  return {
    w: Math.max(NAME_MIN_W, w + icon + NAME_PAD_X * 2),
    h: lines.length * LINE + NAME_PAD_Y * 2,
    lines,
    truncated,
  }
}

// 番号を振る設定のときの、矢印の番号（上から順。1 から）
const arrowNumbers = (steps: readonly Step[]): Map<string, number> =>
  new Map(
    flatSteps(steps)
      .filter(isArrow)
      .map((s, i) => [s.id, i + 1]),
  )

// 番号 n の付いた矢印の字
const numbered = (caption: string, n: number | undefined) => (n === undefined ? caption : `${n}. ${caption}`)

// 囲みの入れ子の深さ
const deepest = (steps: readonly Step[]): number =>
  Math.max(0, ...steps.flatMap(s => holdersOf(s).map(h => 1 + deepest(h.steps))))

export interface LayoutOptions {
  paper: Size
  grow: GrowSides | typeof NO_GROW
  numbers: boolean
  pictureSize: (picture: Picture) => Size // 箱の代わりの絵の大きさ
  // 改ページ: 印刷区画の境目をまたぐ行を送る。repeat なら、送った先の頭に名前の箱の場所を空ける
  breaks?: { repeat: boolean }
}

// 1 本に付けた補足の字の幅: 行が REMARK_LINES までに収まる、いちばん狭い幅（字の数 chars までで収まらなければ、その幅）
const fewLines = (caption: string, chars: number): number => {
  for (let n = NARROWEST; n < chars; n++) {
    const t = wrapped(caption, charsWidth(n))
    if (t.lines.length <= REMARK_LINES) return t.w
  }
  return wrapped(caption, charsWidth(chars)).w
}

// 縦の線の位置と、図の左右の端。chars は矢印の字を折り返す字の数。remarkChars は、1 本に付けた補足のために間を広げるときの字の数（0 なら広げない）
function columns(
  data: Sequence,
  heads: readonly { w: number }[],
  texts: ReadonlyMap<string, string>,
  chars: number,
  remarkChars: number,
) {
  const max = charsWidth(chars)
  const at = new Map(data.lifelines.map((l, i) => [l.id, i]))
  const gaps = heads.slice(1).map((h, i) => Math.max(COLUMN_MIN, ((heads[i]?.w ?? 0) + h.w) / 2 + COLUMN_GAP))
  let tail = 0 // いちばん右の線から、右へはみ出す字の長さ
  const spans: { a: number; b: number; need: number }[] = []
  for (const s of flatSteps(data.steps)) {
    if (isBlock(s) || s.kind === "alt") continue
    const from = at.get(s.from) ?? 0
    const to = at.get(s.to ?? s.from) ?? from
    const w = wrapped(texts.get(s.id) ?? s.caption, max).w
    if (from !== to) {
      const need = s.kind === "remark" ? w + REMARK_PAD_X * 2 - REMARK_OVER * 2 : w + TEXT_SIDE * 2 + BAR_W
      spans.push({ a: Math.min(from, to), b: Math.max(from, to), need })
    } else if (isArrow(s)) {
      const need = BAR_W / 2 + BAR_SHIFT * 2 + SELF_W + SELF_TEXT + w
      if (from < gaps.length) spans.push({ a: from, b: from + 1, need: need + BAR_W })
      else tail = Math.max(tail, need)
    } else if (gaps.length > 0 && remarkChars > 0) {
      const need = fewLines(s.caption, remarkChars) + REMARK_PAD_X * 2
      const inner = from > 0 && from < gaps.length
      const edge = (heads[from]?.w ?? 0) / 2
      spans.push({
        a: Math.max(0, from - 1),
        b: Math.min(gaps.length, from + 1),
        need: inner ? need + REMARK_CLEAR * 2 : need + REMARK_CLEAR - edge,
      })
    }
  }
  for (const s of spans.sort((x, y) => x.b - x.a - (y.b - y.a))) {
    const lack = s.need - gaps.slice(s.a, s.b).reduce((sum, g) => sum + g, 0)
    if (lack > 0) for (let i = s.a; i < s.b; i++) gaps[i] = (gaps[i] ?? 0) + lack / (s.b - s.a)
  }
  const first = (heads[0]?.w ?? 0) / 2
  const xs = [first]
  for (const g of gaps) xs.push((xs.at(-1) ?? 0) + g)
  const side = deepest(data.steps) > 0 ? BLOCK_SIDE : 0
  const right = (xs.at(-1) ?? 0) + Math.max((heads.at(-1)?.w ?? 0) / 2, tail)
  return { xs, right, side, width: right + side * 2, max }
}

export function layoutSequence(
  data: Sequence,
  { paper, grow, numbers, pictureSize, breaks }: LayoutOptions,
): SequenceLayout {
  const sizes = data.lifelines.map(l => headSize(l, pictureSize))
  const order = numbers ? arrowNumbers(data.steps) : new Map<string, number>()
  const captions = new Map(
    flatSteps(data.steps).flatMap(s =>
      isArrow(s) || s.kind === "remark" ? [[s.id, numbered(s.caption, order.get(s.id))] as const] : [],
    ),
  )
  const growing = grow !== NO_GROW
  const room = paper.w - MARGIN * 2
  const narrower = growing ? [] : TEXT_CHARS.slice(1)
  // 補足のために間を広げるのは、紙 1 枚の幅に収まる間だけ（右へ増える紙でも）。収まらなければ、補足は行を増やして縦に伸びる
  let cols = columns(data, sizes, captions, TEXT_CHARS[0], TEXT_CHARS[0])
  for (const n of [...TEXT_CHARS.slice(1), 0])
    if (cols.width > room) cols = columns(data, sizes, captions, TEXT_CHARS[0], n)
  for (const chars of narrower) if (cols.width > room) cols = columns(data, sizes, captions, chars, 0)
  const left = MARGIN + cols.side + Math.max(0, (room - cols.width) / 2)
  const right = left + cols.right
  const headH = Math.max(...sizes.map(s => s.h))
  const boxH = Math.max(0, ...sizes.map(s => (s.picture ? 0 : s.h)))
  const heads: LaidHead[] = data.lifelines.map((l, i) => {
    const s: ReturnType<typeof headSize> = sizes[i] ?? { w: 0, h: 0, lines: [], truncated: false }
    const cx = left + (cols.xs[i] ?? 0)
    const h = s.picture ? s.h : boxH
    const y = MARGIN + headH - h
    const box = { x: cx - s.w / 2, y, w: s.w, h }
    const pic = s.picture?.size
    return {
      id: l.id,
      cx,
      ...box,
      text: pic ? { ...box, y: y + pic.h, h: h - pic.h } : box,
      ...(s.picture && pic ? { picture: { of: s.picture.of, rect: { x: cx - pic.w / 2, y, ...pic } } } : {}),
      lines: s.lines,
      truncated: s.truncated,
      ...(l.icon === undefined ? {} : { icon: l.icon }),
      ...(l.color === undefined ? {} : { color: l.color }),
    }
  })
  const cxOf = new Map(heads.map(h => [h.id, h.cx]))

  const repeats: number[] = []
  let y = MARGIN + headH + HEAD_GAP
  const top = breaks?.repeat ? MARGIN + headH + HEAD_GAP : MARGIN // 2 つ目からの印刷区画の、最初の行の高さ
  // 次の印刷区画の頭の余白に入っていれば、最初の行の高さまで進めて、名前の箱を描かせる（囲みを閉じる余白だけで境目を越えたときも）
  const enter = () => {
    const start = Math.floor(y / paper.h) * paper.h
    if (!breaks || start === 0 || y >= start + top) return
    y = start + top
    if (breaks.repeat) repeats.push(start + MARGIN)
  }
  // 高さ h の行を置く所を空ける: 印刷区画の境目をまたぐなら、次の印刷区画の頭まで送る（印刷区画より高い行は送らない）
  const make = (h: number) => {
    if (!breaks) return
    enter()
    if (h > paper.h - top - MARGIN) return
    const sheet = Math.floor(y / paper.h)
    if (y + h <= (sheet + 1) * paper.h - MARGIN) return
    y = (sheet + 1) * paper.h
    enter()
  }

  // 矢印の左右の端は、処理バーが決まってから書く
  const arrows: (LaidArrow & { from: string; to: string })[] = []
  const remarks: LaidRemark[] = []
  const blocks: LaidBlock[] = []
  const rows: Row[] = []
  const slots: Slot[] = []
  const ys = new Map<string, number>()

  // 置いて、その上の端を返す
  const placeArrow = (s: Arrow): number => {
    const a = cxOf.get(s.from) ?? left
    const b = cxOf.get(s.to) ?? left
    const caption = captions.get(s.id) ?? s.caption
    const base = { kind: s.kind, id: s.id, from: s.from, to: s.to }
    if (s.from === s.to) {
      const t = wrapped(caption, cols.max)
      const h = Math.max(SELF_H * 2, t.h)
      make(h)
      const text = {
        x: a + BAR_W / 2 + BAR_SHIFT + SELF_W + SELF_TEXT,
        y: y + Math.max(0, (SELF_H - t.h) / 2),
        w: t.w,
        h: t.h,
      }
      arrows.push({ ...base, self: true, x1: a, x2: a, y, text, lines: t.lines })
      ys.set(s.id, y + SELF_H)
      y += h
      return text.y
    }
    // 離れた 2 本の間の字は、間いっぱいまで使って折り返す
    const t = wrapped(caption, Math.max(cols.max, Math.abs(b - a) - TEXT_SIDE * 2 - BAR_W))
    const h = t.h + TEXT_GAP
    make(h + BAR_W)
    arrows.push({
      ...base,
      self: false,
      x1: a,
      x2: b,
      y: y + h,
      text: { x: (a + b) / 2 - t.w / 2, y, w: t.w, h: t.h },
      lines: t.lines,
    })
    y += h
    ys.set(s.id, y)
    return y - h
  }

  const placeRemark = (s: Extract<Step, { kind: "remark" }>): number => {
    const a = cxOf.get(s.from) ?? left
    const b = cxOf.get(s.to ?? s.from) ?? a
    const over = a !== b
    const width = Math.abs(b - a) + REMARK_OVER * 2
    // 1 本に付けた補足は、両隣の縦の線にかからない所（端のライフラインなら、図の端まで）に収める
    const i = heads.findIndex(h => h.id === s.from)
    const before = heads[i - 1]
    const after = heads[i + 1]
    const from = before ? before.cx + REMARK_CLEAR : left
    const to = after ? after.cx - REMARK_CLEAR : Math.max(right, a)
    const alone = heads.length === 1 ? cols.max : Math.min(cols.max, to - from - REMARK_PAD_X * 2)
    const t = wrapped(s.caption, over ? width - REMARK_PAD_X * 2 : alone)
    const w = over ? width : t.w + REMARK_PAD_X * 2
    const h = t.h + REMARK_PAD_Y * 2
    make(h)
    const x = over ? Math.min(a, b) - REMARK_OVER : Math.max(from, Math.min(a - w / 2, to - w))
    remarks.push({ id: s.id, x, y, w, h, lines: t.lines })
    y += h
    return y - h
  }

  const placeBlock = (s: Exclude<Step, Arrow | { kind: "remark" }>, depth: number): number => {
    const x = left - cols.side + depth * BLOCK_INSET
    const w = right + cols.side - depth * BLOCK_INSET - x
    const parts = s.kind === "alt" ? s.sections : [{ id: s.id, caption: s.caption, steps: s.steps }]
    const sections: LaidSection[] = []
    let head = 0
    parts.forEach((p, i) => {
      const t = wrapped(p.caption, Math.max(charsWidth(7), w - TAG_W - SECTION_PAD * 2))
      const h = Math.max(TAG_H, t.h + 4)
      make(h + LINE + ROW_GAP) // 見出しだけを前の印刷区画に残さない
      if (i === 0) head = y
      const start = y
      y += h + BLOCK_PAD
      placeAll(p.steps, p.id, depth + 1)
      y += BLOCK_PAD
      enter()
      const skip = i === 0 ? TAG_W : SECTION_PAD
      const text = { x: x + skip, y: start + 2, w: w - skip - SECTION_PAD, h: h - 4 }
      sections.push({ id: p.id, x, y: start, w, h: y - start, headH: h, text, lines: t.lines })
    })
    // 改ページで送ったときも、区切りは次の区切りの頭まで続ける
    for (const [i, one] of sections.entries()) {
      const next = sections[i + 1]
      if (next) one.h = next.y - one.y
    }
    blocks.push({ id: s.id, kind: s.kind, x, y: head, w, h: y - head, sections })
    return head
  }

  function placeAll(steps: readonly Step[], into: string | undefined, depth: number) {
    const slot = (index: number, at: number) => slots.push({ ...(into === undefined ? {} : { into }), index, y: at })
    slot(0, y - (steps.length === 0 ? 0 : ROW_GAP / 2))
    steps.forEach((s, i) => {
      const at = isArrow(s) ? placeArrow(s) : s.kind === "remark" ? placeRemark(s) : placeBlock(s, depth)
      rows.push({ id: s.id, top: at, bottom: y })
      slot(i + 1, y + ROW_GAP / 2)
      y += ROW_GAP
    })
    if (steps.length === 0) y += LINE // 空の並びも、置く所が見える高さにする
  }
  placeAll(data.steps, undefined, 0)

  const bars = barsOf(data.steps, ys)
  const laidArrows = arrows.map(({ from, to, ...a }): LaidArrow => {
    if (a.self) {
      const start = barEdges(bars, from, a.y).right
      const end = barEdges(bars, to, a.y + SELF_H).right
      return { ...a, x1: a.x1 + start, x2: a.x2 + end }
    }
    const e1 = barEdges(bars, from, a.y)
    const e2 = barEdges(bars, to, a.y)
    return a.x2 > a.x1
      ? { ...a, x1: a.x1 + e1.right, x2: a.x2 - e2.left }
      : { ...a, x1: a.x1 - e1.left, x2: a.x2 + e2.right }
  })
  const bottom = Math.max(y - ROW_GAP + TAIL, ...bars.map(b => b.bottom + TAIL / 2))
  const extentX = Math.min(left - cols.side, ...remarks.map(r => r.x))
  const extentRight = Math.max(right + cols.side, ...remarks.map(r => r.x + r.w))
  const extent = { x: extentX, y: MARGIN, w: extentRight - extentX, h: bottom - MARGIN }
  const overflow = growing
    ? "none"
    : extentRight > paper.w || extentX < 0
      ? "width"
      : bottom > paper.h
        ? "height"
        : "none"
  return { heads, bottom, arrows: laidArrows, remarks, blocks, bars, rows, slots, repeats, overflow, extent }
}

// ページ page を並べたもの（シーケンス図でなければ null）。setting はそのページで効いている設定の値、grow はページの増やす向き。
// data は並べる中身（ビューの、書いている字を重ねた物など。無ければページの中身）
export function laidPage(
  catalog: CoreCatalog,
  page: ItemPage,
  on: { setting: SettingReader; grow: GrowSides | typeof NO_GROW; breaks?: LayoutOptions["breaks"] },
  data: Sequence | undefined = sequenceOf(page),
): SequenceLayout | null {
  if (!data) return null
  return layoutSequence(data, {
    paper: paperSize(catalog, page),
    grow: on.grow,
    numbers: on.setting(NUMBERS),
    pictureSize: picture => pictureSize(catalog, picture),
    ...(on.breaks ? { breaks: on.breaks } : {}),
  })
}

// 可変ページで、図が入るだけ印刷区画を並べた数と広さ（spare なら、増やす向きに空きの印刷区画を足す）
export const laidArea = (paper: Size, grow: GrowSides, laid: SequenceLayout, spare: boolean) => {
  const extent: Rect | typeof NO_EXTENT = laid.extent
  return grownArea(paper, grow, extent, spare)
}
