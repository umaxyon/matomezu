// ディレクトリ構成図の並べ方: 根のフォルダと中身の入れ子から、紙の上の行と罫線を決める（データに位置は持たない）。
// 上から下へ 1 行ずつ並べ、中身は深さごとに字下げする（閉じたフォルダの中身は並べない）。行は、アイコンとその右の名前（1 行。折り返さない）。
// 罫線は、フォルダのアイコンの真ん中から下へ、最後の中身の行まで縦に引き、そこから中身ごとにアイコンの手前まで横に引く。
// フォルダの開け閉めの印（▸・▾）は、その行へ横に引く線の付け根（根は、根のアイコンの左）に置く。
// 説明は、いちばん右まで伸びた行の右から NOTE_GAP 空けた所に、どの行もそろえて 1 行で置く。紙の右に収まらない分は … で切り、
// 行が紙の幅の NOTE_LIMIT を超えて右へ伸びていれば、説明はどれも出さない。
// ページの設定の項目（notes.ts）で、説明を出さない・説明の前に「・・・」を付ける・説明の列の左から DIVIDER_GAP 空けた所に紙を縦に分ける区切り線を引く、を選べる
// ページの行と説明を並べた物（laidPage）と、その外枠と広さ（laidExtentOf・laidArea）も置く（ビュー・印刷が使う）
import type { CoreCatalog, ItemPage, Point, Rect, Size } from "../../../plugin-api"
import {
  clampRich,
  EMPTY_LINE,
  type GrowSides,
  grownArea,
  NO_GROW,
  PLAIN_HEAD,
  paperSize,
  parseRich,
  type RichLine,
  richWidth,
  type SettingReader,
  TEXT_LOOK,
  wrapRich,
} from "../../base"
import { rowsOf } from "./edit"
import { type DirFolder, dirRootOf, type Kind } from "./node"
import { NOTE_DEFAULT, NOTES, type NoteLook } from "./notes"

export const MARGIN = 24 // 紙の辺と、いちばん外の行の間
export const ROW = 24 // 1 行の高さ
export const INDENT = 24 // 1 段の字下げ
export const ICON = 16 // アイコンの大きさ
const NAME_GAP = 6 // アイコンと名前の間
const TICK_GAP = 3 // 横の罫線の端と、アイコンの間
export const NOTE_GAP = 70 // いちばん右まで伸びた行と、説明の間
export const NOTE_LIMIT = 0.8 // 行がこの割合より紙の右へ伸びたら、説明を出さない
export const DIVIDER_GAP = 10 // 区切り線と、説明の列の左の間
const DOTS = "・・・ " // 説明の前に付ける印

// 名前の字（標準は普通の太さ。**…** で囲んだ所が太字）
const FONT = { size: TEXT_LOOK.caption.size, weight: 400 } as const

export interface LaidRow {
  id: string
  kind: Kind
  name: string
  line: RichLine // 見せる名前（装飾の区切りの並び）
  icon?: string // 選んだアイコン（無ければ種類の既定）
  closed: boolean // 閉じたフォルダ
  hasKids: boolean // 中身のあるフォルダ
  x: number // アイコンの左
  y: number // 行の上
  w: number // アイコンから名前の右まで
  h: number
  toggle: Point | null // 開け閉めの印の真ん中（フォルダだけ）
  note: RichLine | null // 見せる説明（装飾の区切りの並び。… で切った物。無い・出さないなら null）
  noteTruncated: boolean // 説明を、紙の右で … で切ったか、行が右へ伸びて出さないか（説明を出さない設定なら切れていない）
}

export interface DirLayout {
  rows: LaidRow[]
  lines: { from: Point; to: Point }[] // 罫線（縦か横の線分）
  notes: { x: number; w: number } | null // 説明の列の左と幅（出さないなら null）
  divider: { from: Point; to: Point } | null // 紙を縦に分ける区切り線（上下は紙の辺から MARGIN 空ける。引かないなら null）
  fits: boolean // どの行も紙に収まるか
}

// 深さ depth の行のアイコンの左
const iconX = (depth: number) => MARGIN + INDENT + depth * INDENT

// 名前の幅
const nameWidth = (name: string): number => {
  const [line] = parseRich(name.replace(/\n/g, " "), "rich")
  return Math.ceil(richWidth(line ?? EMPTY_LINE, FONT))
}

// 名前の行の左（アイコンの左 x から）
export const nameLeft = (x: number): number => x + ICON + NAME_GAP

// その場の編集の入力Formの幅: 見せている名前の幅 shown か、書いた字 raw を 1 行で描いた幅（記号は外し、太字は太字の幅）の広いほうに、余白と入力Formの枠を足す
export const editorWidth = (raw: string, shown: number): number =>
  Math.max(shown, Math.ceil(richWidth({ head: PLAIN_HEAD, runs: parseRich(raw, "rich").flatMap(l => l.runs) }, FONT))) +
  EDITOR_PAD * 2 +
  16
const EDITOR_PAD = 4

// 根 root を大きさ paper の紙に並べる（look は説明の見せ方。無ければ既定）。variable（可変ページ）なら右と下へ印刷区画が増えるので、
// いつも紙に入り（fits）、説明は切らずに 1 行で置き（行がどれほど右へ伸びても出す）、説明の区切りの縦の線は最後の行まで引く
export function layoutDir(
  root: DirFolder,
  paper: { w: number; h: number },
  look: NoteLook = NOTE_DEFAULT,
  variable = false,
): DirLayout {
  const rows = rowsOf(root)
  const laid = rows.map(({ node, depth }, i): LaidRow => {
    const x = iconX(depth)
    const y = MARGIN + i * ROW
    const [line] = parseRich(node.name.replace(/\n/g, " "), "rich")
    const folder = node.kind === "folder" ? node : null
    return {
      id: node.id,
      kind: node.kind,
      name: node.name,
      line: line ?? EMPTY_LINE,
      ...(node.icon ? { icon: node.icon } : {}),
      closed: folder?.closed === true,
      hasKids: (folder?.children?.length ?? 0) > 0,
      x,
      y,
      w: ICON + NAME_GAP + nameWidth(node.name),
      h: ROW,
      toggle: folder ? { x: x - INDENT + ICON / 2, y: y + ROW / 2 } : null,
      note: null,
      noteTruncated: false,
    }
  })
  const at = new Map(rows.map((r, i) => [r.node.id, i]))
  const lines: DirLayout["lines"] = []
  for (const [i, r] of rows.entries()) {
    const row = laid[i]
    if (!row) continue
    if (r.depth > 0) {
      const from = { x: row.x - INDENT + ICON / 2, y: row.y + ROW / 2 }
      lines.push({ from, to: { x: row.x - TICK_GAP, y: from.y } })
    }
    const kids = r.node.kind === "folder" && !r.node.closed ? (r.node.children ?? []) : []
    const last = kids.at(-1)
    const end = last ? laid[at.get(last.id) ?? -1] : undefined
    if (end) {
      const x = row.x + ICON / 2
      lines.push({ from: { x, y: row.y + ROW / 2 + ICON / 2 }, to: { x, y: end.y + ROW / 2 } })
    }
  }
  const fits = variable || laid.every(r => r.x + r.w <= paper.w - MARGIN && r.y + r.h <= paper.h - MARGIN)
  const texts = rows.map(r => {
    const text = r.node.description?.replace(/\n/g, " ")
    return text ? (look.dots ? DOTS + text : text) : null
  })
  const notes = !look.shown ? null : variable ? wideNotes(laid, texts) : notesOf(laid, paper.w)
  for (const [i, shown] of texts.entries()) {
    const row = laid[i]
    if (!row || !shown || !look.shown) continue
    if (!notes) {
      row.noteTruncated = true
      continue
    }
    const wrapped = variable ? [] : wrapRich(shown, notes.w, FONT, "rich")
    row.note = variable ? (parseRich(shown, "rich")[0] ?? null) : (clampRich(wrapped, 1, notes.w, FONT)[0] ?? null)
    row.noteTruncated = wrapped.length > 1
  }
  const x = notes ? notes.x - DIVIDER_GAP : 0
  const bottom = variable ? Math.max(paper.h - MARGIN, ...laid.map(r => r.y + r.h)) : paper.h - MARGIN
  const divider = notes && look.divider ? { from: { x, y: MARGIN }, to: { x, y: bottom } } : null
  return { rows: laid, lines, notes, divider, fits }
}

// 説明の列（いちばん右まで伸びた行の右から NOTE_GAP。紙の右の余白まで）。行が紙の幅の NOTE_LIMIT を超えて伸びた・列の幅が無ければ null
function notesOf(rows: readonly LaidRow[], paperW: number): { x: number; w: number } | null {
  const right = Math.max(...rows.map(r => r.x + r.w))
  const x = right + NOTE_GAP
  const w = paperW - MARGIN - x
  return right > paperW * NOTE_LIMIT || w <= 0 ? null : { x, w }
}

// 可変ページの説明の列（いちばん右まで伸びた行の右から NOTE_GAP。幅はいちばん長い説明の 1 行の幅）。説明が無ければ null
function wideNotes(rows: readonly LaidRow[], texts: readonly (string | null)[]): { x: number; w: number } | null {
  const w = Math.max(0, ...texts.map(t => (t ? Math.ceil(richWidth(parseRich(t, "rich")[0] ?? EMPTY_LINE, FONT)) : 0)))
  return w > 0 ? { x: Math.max(...rows.map(r => r.x + r.w)) + NOTE_GAP, w } : null
}

// 並べた行の下端に余白を足した高さ（可変ページの広さを測るのに使う）
const laidBottom = (rows: readonly LaidRow[]): number => Math.max(0, ...rows.map(r => r.y + r.h)) + MARGIN

// 並べた行と説明の右端に余白を足した幅（可変ページの広さを測るのに使う）
export const laidRight = (laid: DirLayout): number =>
  Math.max(0, ...laid.rows.map(r => r.x + r.w), laid.notes ? laid.notes.x + laid.notes.w : 0) + MARGIN

// ページ page の行と説明を並べたもの（根の無いページは null）。setting はそのページで効いている設定の値、grow はページの増やす向き。
// root は並べる根（ビューが、書いている字を重ねた根を渡す。無ければページの根）
export function laidPage(
  catalog: CoreCatalog,
  page: ItemPage,
  { setting, grow }: { setting: SettingReader; grow: GrowSides | typeof NO_GROW },
  root: DirFolder | undefined = dirRootOf(page),
): DirLayout | null {
  const paper = paperSize(catalog, page)
  return root ? layoutDir(root, paper, setting(NOTES), grow !== NO_GROW) : null
}

// 可変ページで、並べた行と説明 laid が入るだけ印刷区画を並べた数と広さ（spare なら、増やす向きに空きの印刷区画を足す。ビューがステージに知らせる広さ）
export const laidArea = (paper: Size, grow: GrowSides, laid: DirLayout, spare: boolean) =>
  grownArea(paper, grow, laidExtentOf(laid), spare)

// 並べた行と説明 laid の外枠（左上は紙の原点）
export const laidExtentOf = (laid: DirLayout): Rect => ({ x: 0, y: 0, w: laidRight(laid), h: laidBottom(laid.rows) })
