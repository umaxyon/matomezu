// クラスの箱とテーブルの箱の大きさと行の並び: 上に見出し（ステレオタイプと名前）、区切り線の下に行の区画（クラスは属性と操作の 2 つ、テーブルは列の 1 つ）。
// 高さは中身から決まり（見出しと行の数）、簡略表示とフル表示で変わらない（簡略で隠すステレオタイプの分も見出しに空けておく）。
// 幅は置いたアイテムの w（利用者が決める）。無ければ文字から決まる幅（フル表示の一番長い行が入る幅。MIN_W から MAX_W の間）。
// 文字の幅は base の textWidth で計算するので、画面でも常駐でも同じ。画面（ClassView・TableView）はこの値のとおりに描く
import type { Point, Size } from "../../../plugin-api"
import type { PortPart } from "../../base"
import { type Font, textWidth } from "../../base"
import { type AttrRow, attrText, type ColumnRow, columnTexts, type OpRow, opText, stereotypeText } from "./model"

// 箱の見た目の寸法（px。どのテーマでも同じ）。ビューの CSS と同じ値にする
export const BOX_LOOK = {
  border: 1,
  padX: 8, // 行と見出しの左右の余白
  padY: 4, // 見出しの上下の余白
  section: 4, // 行の区画の上下の余白
  name: 18, // 名前の行の高さ
  stereotype: 14, // ステレオタイプの行の高さ
  row: 18, // 行の高さ
  gap: 8, // テーブルの列の、キー・名前・型の間
  nameFont: { size: 13, weight: 700 } satisfies Font,
  stereotypeFont: { size: 11, weight: 400 } satisfies Font,
  rowFont: { size: 12, weight: 400 } satisfies Font,
} as const
const L = BOX_LOOK

export const BOX_MIN_W = 120
const BOX_MAX_W = 400

// 見出しの高さ（ステレオタイプがあればその分も。簡略表示でも同じ）
export const headHeight = (stereotype: string): number =>
  2 * L.padY + L.name + (stereotypeText(stereotype) === "" ? 0 : L.stereotype)

// 行の区画の高さ（行が無くても上下の余白は空ける）
export const sectionHeight = (rows: number): number => 2 * L.section + rows * L.row

// 区画の中の行の帯（形の左上からの y）。from は区画の上の縁の y
const bands = (ids: readonly string[], from: number): PortPart[] =>
  ids.map((id, i) => ({ id, y: from + L.section + i * L.row, h: L.row }))

export interface ClassLike {
  props: { name: string; stereotype: string }
  attrs?: readonly AttrRow[]
  ops?: readonly OpRow[]
}
export interface TableLike {
  props: { name: string }
  columns?: readonly ColumnRow[]
}

// クラスの箱の縦の並び: 見出しの下の区切り線の y、属性と操作の区画の上の縁の y、全体の高さ
export function classLayout(c: ClassLike): { attrsTop: number; opsTop: number; h: number } {
  const head = L.border + headHeight(c.props.stereotype)
  const attrsTop = head + 1
  const opsTop = attrsTop + sectionHeight(c.attrs?.length ?? 0) + 1
  return { attrsTop, opsTop, h: opsTop + sectionHeight(c.ops?.length ?? 0) + L.border }
}

export function tableLayout(t: TableLike): { columnsTop: number; h: number } {
  const columnsTop = L.border + headHeight("") + 1
  return { columnsTop, h: columnsTop + sectionHeight(t.columns?.length ?? 0) + L.border }
}

// 接点パート（行の帯。上から順）
export const classParts = (c: ClassLike): PortPart[] => {
  const { attrsTop, opsTop } = classLayout(c)
  return [
    ...bands(
      (c.attrs ?? []).map(r => r.id),
      attrsTop,
    ),
    ...bands(
      (c.ops ?? []).map(r => r.id),
      opsTop,
    ),
  ]
}
export const tableParts = (t: TableLike): PortPart[] =>
  bands(
    (t.columns ?? []).map(r => r.id),
    tableLayout(t).columnsTop,
  )

// 行を指さない線の端がつながる 4 点: 上下の辺の真ん中と、見出しの真ん中の高さの左右
export const boxPoints = (size: Size, head: number): Point[] => [
  { x: size.w / 2, y: 0 },
  { x: size.w / 2, y: size.h },
  { x: 0, y: L.border + head / 2 },
  { x: size.w, y: L.border + head / 2 },
]

const clampW = (w: number) => Math.min(BOX_MAX_W, Math.max(BOX_MIN_W, Math.ceil(w)))
const widest = (texts: readonly string[], font: Font) => Math.max(0, ...texts.map(t => textWidth(t, font)))

// クラスの箱の、文字から決まる幅（フル表示の見出しと行が入る幅）
export function classNaturalWidth(c: ClassLike): number {
  const rows = [
    ...(c.attrs ?? []).map(r => attrText(r.props, "full")),
    ...(c.ops ?? []).map(r => opText(r.props, "full")),
  ]
  return clampW(
    2 * L.padX +
      Math.max(
        widest([c.props.name], L.nameFont),
        widest([stereotypeText(c.props.stereotype)], L.stereotypeFont),
        widest(rows, L.rowFont),
      ),
  )
}

// テーブルの列の、キーと名前の列の幅（どの行もそろえる）
export function tableColumns(t: Pick<TableLike, "columns">): { key: number; name: number } {
  const texts = (t.columns ?? []).map(r => columnTexts(r.props, "full"))
  return {
    key: widest(
      texts.map(x => x.key),
      L.rowFont,
    ),
    name: widest(
      texts.map(x => x.name),
      L.rowFont,
    ),
  }
}

export function tableNaturalWidth(t: TableLike): number {
  const texts = (t.columns ?? []).map(r => columnTexts(r.props, "full"))
  const cols = tableColumns(t)
  const type = widest(
    texts.map(x => x.type),
    L.rowFont,
  )
  return clampW(2 * L.padX + Math.max(widest([t.props.name], L.nameFont), cols.key + L.gap + cols.name + L.gap + type))
}
