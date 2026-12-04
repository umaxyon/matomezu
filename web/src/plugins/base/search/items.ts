// 置いたアイテムで描くページ（紙・スライドなど）の検索: 形とつなぐものの定義に search を書き足し、プレゼンテーションの search を itemsSearch で作る。
// 形は shapesText と同じ読む順（子の形は親のあと）に並べ、そのあとにつなぐもの（置いた順）。検索単位の名前は「アイテムの id/物の中の検索単位の名前」
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ConnectorData, ShapeData } from "../../../core/def/item"
import type { PlacedItem } from "../../../core/placed"
import { connectorDef, isShape } from "../../../core/placed"
import type { Page } from "../../../core/schema/book"
import { NO_SHAPE_DEF, shapeDefOf } from "../place/placed"
import { inReadingOrder } from "../place/reading-order"
import { plainText } from "../text/rich"
import {
  innerOfPiece,
  ownedPiece,
  ownerOfPiece,
  type PieceEdits,
  type SearchableDef,
  type SearchChange,
  type SearchPiece,
} from "./search"

// アイテム item の項目 props を替えるアクションとその引数（プレゼンテーションが、自分の並びのアイテムを替えるアクションで作る）
export type PropsChange = (item: string, props: Record<string, unknown>) => SearchChange

// 形・つなぐものの定義の search: 自分と自分の中身（形の content。子の形は除く）の探す文字と、替え方。
// piece は物の中で一意な名前（「/」を含んでよい）。replaceIn の edits の piece も物の中の名前で、項目を替えるなら propsChange で作る
export interface ItemSearchDef<D> {
  piecesOf(item: D): readonly SearchPiece[]
  replaceIn?(item: D, edits: PieceEdits, propsChange: PropsChange): SearchChange | "none"
}

declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    // 探す文字と替え方（書かなければ、キャプション〈captionProp〉を探し、プレゼンテーションの propsChange で替える）
    search?: ItemSearchDef<D>
  }
  interface ConnectorItemExtras<D extends ConnectorData = ConnectorData> {
    // 探す文字と替え方（書かなければ探さない）
    search?: ItemSearchDef<D>
  }
}

// アイテム item の探す文字と替え方（探さない物は none）
function itemSearchOf(catalog: CoreCatalog, item: PlacedItem | ShapeData): ItemSearchDef<unknown> | "none" {
  if ("x" in item) {
    const def = shapeDefOf(catalog, item.item)
    if (def === NO_SHAPE_DEF) return "none"
    if (def.search) return def.search as ItemSearchDef<unknown>
    const prop = def.captionProp
    if (!prop) return "none"
    return {
      piecesOf: shape => {
        const caption = ((shape as ShapeData).props as Record<string, unknown> | undefined)?.[prop]
        return typeof caption === "string" ? [{ piece: prop, text: caption, marks: "rich" }] : []
      },
      replaceIn: (shape, { after }, propsChange) => propsChange((shape as ShapeData).id, { [prop]: after }),
    }
  }
  return (connectorDef(catalog, item.item)?.search as ItemSearchDef<unknown> | undefined) ?? "none"
}

// 形 shape そのものの探す文字（子の形は含めない。textOf を書かない形の文字の元）
export const shapePieces = (catalog: CoreCatalog, shape: ShapeData): readonly SearchPiece[] => {
  const search = itemSearchOf(catalog, shape)
  return search === "none" ? [] : search.piecesOf(shape)
}

// 探す文字の並び pieces を、装飾を外し、空の物を飛ばして改行でつないだ文字
export const piecesText = (pieces: readonly SearchPiece[]): string =>
  pieces
    .map(p => (p.marks === "rich" ? plainText(p.text) : p.text))
    .filter(t => t !== "")
    .join("\n")

// 読む順の、アイテムの並び items の全部（子の形も）
function inOrder(catalog: CoreCatalog, items: readonly PlacedItem[]): (PlacedItem | ShapeData)[] {
  const shapes = (list: readonly ShapeData[]): ShapeData[] =>
    inReadingOrder(catalog, list).flatMap(s => [s, ...shapes(s.shapes ?? [])])
  return [...shapes(items.filter(isShape)), ...items.filter(i => !isShape(i))]
}

// 名前が id のアイテム（子の形も）
function findItem(items: readonly PlacedItem[], id: string): PlacedItem | ShapeData | undefined {
  for (const i of items) {
    if (i.id === id) return i
    if (isShape(i)) {
      const inner = findItem((i.shapes ?? []) as readonly PlacedItem[], id)
      if (inner) return inner
    }
  }
  return undefined
}

// 置いたアイテムの並び（ページの itemsOf）で描くプレゼンテーションの search。替える項目は propsChange のアクションで替える
export function itemsSearch(
  itemsOf: (page: Page) => readonly PlacedItem[],
  propsChange: PropsChange,
): Required<SearchableDef> {
  return {
    byOwner: true,
    piecesOf: (page: Page, catalog: CoreCatalog) =>
      inOrder(catalog, itemsOf(page)).flatMap(item => {
        const search = itemSearchOf(catalog, item)
        if (search === "none") return []
        return search.piecesOf(item).map(p => ({ ...p, piece: ownedPiece(item.id, p.piece) }))
      }),
    replaceIn: (page: Page, edits: PieceEdits, catalog: CoreCatalog) => {
      const item = findItem(itemsOf(page), ownerOfPiece(edits.piece))
      const search = item ? itemSearchOf(catalog, item) : "none"
      if (!item || search === "none" || !search.replaceIn) return "none"
      return search.replaceIn(item, { ...edits, piece: innerOfPiece(edits.piece) }, propsChange)
    },
  }
}
