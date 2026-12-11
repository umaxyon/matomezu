// 置いたアイテムで描くページ（紙・スライドなど）の検索: 形とつなぐものの定義に search を、アクションの定義に searchReplace を書き足し、プレゼンテーションの search を itemsSearch で作る。
// 形は shapesText と同じ読む順（子の形は親のあと）に並べ、そのあとにつなぐもの（置いた順）。検索単位の名前は「アイテムの id/物の中の検索単位の名前」

import type { ActionId } from "../../../core/catalog"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import type { ActionDef } from "../../../core/def/action"
import type { ConnectorData, ShapeData } from "../../../core/def/item"
import { problem } from "../../../core/errors"
import { inspect } from "../../../core/inspect"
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

// 形・つなぐものの定義の search: 自分と自分の中身（形の content。子の形は除く）の探す文字と、項目の値として替える検索単位。
// piece は物の中で一意な名前（「/」を含んでよい）。props に書いた名前の検索単位は、同じ名前の項目をプレゼンテーションの propsChange で替える。
// ほかの検索単位は、そのアイテムを付く先 attach の items に持つアクションの searchReplace で替える（無ければ替えない）
export interface ItemSearchDef<D> {
  piecesOf(item: D): readonly SearchPiece[]
  props?: readonly string[]
}

declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    // 探す文字（書かなければ、キャプション〈captionProp〉を探し、項目の値として替える）
    search?: ItemSearchDef<D>
  }
  interface ConnectorItemExtras<D extends ConnectorData = ConnectorData> {
    // 探す文字（書かなければ探さない）
    search?: ItemSearchDef<D>
  }
  interface ActionExtras {
    // 付く先 attach の items のアイテム item の検索単位を替えるときの、このアクションの引数（edits の piece は物の中の名前。替えられなければ none）。
    // 1 つのアイテムに書けるアクションは 1 つまで（台帳アセンブルのときの確かめ）
    searchReplace?(item: PlacedItem | ShapeData, edits: PieceEdits): unknown
  }
}

// アイテム item の探す文字（探さない物は none）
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
      props: [prop],
    }
  }
  return (connectorDef(catalog, item.item)?.search as ItemSearchDef<unknown> | undefined) ?? "none"
}

// 種類 item のアイテムの検索単位を替えるアクション（searchReplace を書き、attach の items に item を持つ物。ページ page のタイプで使えない物は除く）
function searchReplacerOf(catalog: CoreCatalog, page: Page, item: string): ActionDef | undefined {
  const def = [...catalog.actions.values()].find(
    a => a.searchReplace && (a.attach?.items as readonly string[] | undefined)?.includes(item),
  )
  return def && inspect(catalog, { kind: "type", action: def.id, type: page.type }).value === true ? def : undefined
}

// アクションの searchReplace は、1 つのアイテムに 1 つまでで、付く先 attach の items を持つ（台帳アセンブルのときの確かめ）
export const SEARCH_REPLACE_CHECK: CatalogCheckDef = catalog => {
  const actions = [...catalog.actions.values()].filter(a => a.searchReplace)
  const lacking = actions.filter(a => !a.attach?.items?.length).map(a => problem("E095", { id: a.id }))
  const twice = [...new Set(actions.flatMap(a => a.attach?.items ?? []))].flatMap(item => {
    const [first, ...rest] = actions.filter(a => a.attach?.items?.includes(item))
    return rest.map(a => problem("E096", { id: a.id, item, first: first?.id ?? "" }))
  })
  return [...lacking, ...twice]
}

// 形 shape そのものの探す文字（子の形は含めない。textOf を書かない形の文字の元）
export const shapePieces = (catalog: CoreCatalog, shape: ShapeData): readonly SearchPiece[] => {
  const search = itemSearchOf(catalog, shape)
  return search === "none" ? [] : search.piecesOf(shape)
}

// 探す文字の並び pieces を、装飾を外し、空の物を飛ばして改行でつないだ文字
export const piecesText = (pieces: readonly SearchPiece[]): string =>
  pieces
    .map(p => (p.marks === "none" ? p.text : plainText(p.text, p.marks)))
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
      if (!item || search === "none") return "none"
      const inner = { ...edits, piece: innerOfPiece(edits.piece) }
      if (search.props?.includes(inner.piece)) return propsChange(item.id, { [inner.piece]: inner.after })
      const action = searchReplacerOf(catalog, page, item.item)
      const args = action?.searchReplace?.(item, inner) ?? "none"
      return action && args !== "none" ? { action: action.id as ActionId, args } : "none"
    },
  }
}
