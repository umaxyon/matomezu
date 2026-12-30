// コピーして貼る: 選びから写しを作り（clipOf）、写しをページへ置く（pasted）。
// 写しは、写した形（子孫と中身ごと）と、両端が写した形（子孫も）の中にある線。read_book が返すアイテムのデータと同じ形で、関数を含まない。
// 形の位置（x・y）は、写したときの紙の上の左上（子の形も、根の形にして写す）。貼るときは id をページで重ならないように振り直す

import {
  type CoreCatalog,
  connectorSchema,
  connectorsOf,
  type Declined,
  findShape,
  type ItemPage,
  NO_ITEM,
  PAGE_ITSELF,
  type PlacedConnector,
  type PlacedShape,
  type Point,
  pageItemsOf,
  type ShapeData,
  type ShapeParent,
  type Size,
  walkShapes,
} from "../../../plugin-api"
import {
  allowedItems,
  CANNOT_PLACE,
  declined,
  itemNotAllowedText,
  NO_SHAPE_DEF,
  NO_SIZE,
  placeChild,
  placedSize,
  placeItem,
  renewedIds,
  shapeDefOf,
  shapeThemeFits,
  survivesRenewedIds,
} from "../../base"
import { ancestorsOf, movedShapes } from "./crowd"
import { stepToward } from "./items"
import {
  freeAt,
  HOLDS_CHILDREN,
  holdsChildren,
  isDeclined,
  parsePlaced,
  placedOrDeclined,
  triedAt,
} from "./place-target"
import { subtreeOf } from "./reparent"

export interface Clip {
  shapes: PlacedShape[] // 写した形。x・y は紙の上の左上
  connectors: PlacedConnector[] // 両端が写した形の中にある線
}

// OS のクリップボードから読んだ値 data を、写しとして確かめる（古い版の窓や外のページからも来るので、形の定義の項目と中身の形まで見る。表に無い形・線は通らない）。合わなければ null
export function clipOfData(catalog: CoreCatalog, data: unknown): Clip | null {
  if (typeof data !== "object" || data === null || !("shapes" in data) || !("connectors" in data)) return null
  const { shapes, connectors } = data
  if (!Array.isArray(shapes) || !Array.isArray(connectors) || shapes.length === 0) return null
  const placed: PlacedShape[] = []
  for (const shape of shapes) {
    const one =
      typeof shape === "object" && shape !== null && "item" in shape && typeof shape.item === "string"
        ? parsePlaced(catalog, shape as { item: string })
        : null
    if (one === null) return null
    placed.push(one)
  }
  const lines: PlacedConnector[] = []
  for (const line of connectors) {
    const def =
      typeof line === "object" && line !== null && "item" in line && typeof line.item === "string"
        ? catalog.items.get(line.item)
        : undefined
    const parsed = def?.kind === "connector" ? connectorSchema(def).safeParse(line) : undefined
    if (!parsed?.success) return null
    lines.push(parsed.data as PlacedConnector)
  }
  return { shapes: placed, connectors: lines }
}

// 選び selection（ページ page のアイテムの id）から作る写し。写せる形を選んでいなければ null、写せない形が混じれば "uncopyable"。
// 選んだ形の子孫は、その形と一緒に写す（祖先も選んでいる形は、根にしない）
export function clipOf(catalog: CoreCatalog, page: ItemPage, selection: readonly string[]): Clip | "uncopyable" | null {
  const chosen = new Set(selection)
  const roots = walkShapes(page).filter(
    s => chosen.has(s.shape.id) && !ancestorsOf(page, s.shape.id).some(a => chosen.has(a)),
  )
  if (roots.length === 0) return null
  if (
    !survivesRenewedIds(
      catalog,
      roots.map(r => r.shape),
    )
  )
    return "uncopyable"
  const inside = new Set(roots.flatMap(r => [...subtreeOf(page, r.shape.id)]))
  return {
    shapes: roots.map(r => {
      const { edgeAttachment: _, ...shape } = r.shape
      return { ...shape, x: r.at.x, y: r.at.y }
    }),
    connectors: connectorsOf(page).filter(c => inside.has(c.from) && inside.has(c.to)),
  }
}

// 形の木にある id（根と、どの深さの子孫）
function shapeIds(shape: ShapeData): string[] {
  return [shape.id, ...(shape.shapes ?? []).flatMap(shapeIds)]
}

// 渡された写しの形・線 raw の、断りの文で呼ぶ名前（id があればその id、無ければ並びの中の位置 at）
function labelOf(raw: unknown, kind: "shape" | "line", at: string): string {
  const id = typeof raw === "object" && raw !== null ? (raw as { id?: unknown }).id : undefined
  return typeof id === "string" ? `${kind} ${id}` : at
}

// 渡された形 raw（断りの文では label と呼ぶ）を確かめた形。ページのタイプが置けるアイテム・使えるテーマ・写せる形だけ。子の形もたどる。
// 通らなければ、通らなかった形と、その形の何が合わないかを名指す断り
function parsedTree(
  catalog: CoreCatalog,
  page: Pick<ItemPage, "type">,
  raw: unknown,
  label: string,
): PlacedShape | Declined {
  if (typeof raw !== "object" || raw === null || typeof (raw as { item?: unknown }).item !== "string")
    return declined(`${label} has no item: give the item's data as read_book gives it`)
  const value = raw as { item: string; shapes?: unknown; [field: string]: unknown }
  if (!allowedItems(catalog, page).includes(value.item))
    return declined(`${label}: ${itemNotAllowedText(page.type, value.item)}`)
  const shape = placedOrDeclined(catalog, value)
  if (isDeclined(shape)) return declined(`${label}: ${shape.declined}`)
  if (!shapeThemeFits(catalog, page.type, shape))
    return declined(`the theme of ${label} is not one page type ${page.type} can use`)
  const def = shapeDefOf(catalog, shape.item)
  if (def !== NO_SHAPE_DEF && def.survivesRenewedIds === false)
    return declined(`${label} cannot be copied: ${shape.item} does not keep its data under new ids`)
  const children = Array.isArray(value.shapes) ? value.shapes : []
  for (const [i, child] of children.entries()) {
    const checked = parsedTree(catalog, page, child, labelOf(child, "shape", `${label}.shapes[${i}]`))
    if (isDeclined(checked)) return checked
  }
  return shape
}

// 渡された線 raw（断りの文では label と呼ぶ）を確かめた線。ページのタイプが置けるつなぐものだけ。通らなければ、何が合わないかを名指す断り
function parsedConnector(
  catalog: CoreCatalog,
  page: Pick<ItemPage, "type">,
  raw: unknown,
  label: string,
): PlacedConnector | Declined {
  const item = typeof raw === "object" && raw !== null ? (raw as { item?: unknown }).item : undefined
  if (typeof item !== "string") return declined(`${label} has no item: give the line's data as read_book gives it`)
  const def = catalog.items.get(item)
  if (def?.kind !== "connector") return declined(`${label}: ${item} is not a connector`)
  if (!allowedItems(catalog, page).includes(def.id)) return declined(`${label}: ${itemNotAllowedText(page.type, item)}`)
  const result = connectorSchema(def).safeParse(raw)
  if (result.success) return result.data as unknown as PlacedConnector
  const issue = result.error.issues[0]
  const where = issue && issue.path.length > 0 ? issue.path.map(String).join(".") : "the data"
  return declined(`${label}: ${where} does not fit ${item}: ${issue?.message ?? "not its shape"}`)
}

// 写しの根の形が占める範囲（紙の上の左上と大きさ）
function boxOf(catalog: CoreCatalog, shapes: readonly PlacedShape[]): { origin: Point; size: Size } | null {
  const sizes = shapes.map(s => placedSize(catalog, s))
  if (sizes.length === 0 || sizes.some(s => s === NO_SIZE)) return null
  const known = sizes as Size[]
  const origin = { x: Math.min(...shapes.map(s => s.x)), y: Math.min(...shapes.map(s => s.y)) }
  const far = {
    x: Math.max(...shapes.map((s, i) => s.x + (known[i]?.w ?? 0))),
    y: Math.max(...shapes.map((s, i) => s.y + (known[i]?.h ?? 0))),
  }
  return { origin, size: { w: far.x - origin.x, h: far.y - origin.y } }
}

// 貼ったときの、写しの大きさ（根の形が占める範囲）。大きさが決まらなければ null
const clipSize = (catalog: CoreCatalog, clip: Clip): Size | null => boxOf(catalog, clip.shapes)?.size ?? null

export interface PasteArgs {
  parent?: string | undefined // 入れる先の形（無ければページ）。at はその左上から
  at?: Point | undefined // 写しの範囲の左上（無ければ入れる先の最初の空き）
  crowd?: "refuse" | "push" | undefined
  shapes: readonly unknown[]
  connectors?: readonly unknown[] | undefined
}

export interface Pasted {
  next: ItemPage
  items: string[] // 貼った根の形の id
  at: Point // 写しの範囲の左上
}

// 写しをページに貼ったページ。貼れなければ、わけを名指す断り: 写しが使えない（ブックで使えないアイテム・テーマ・写せない形・壊れた線。どの形・線か）・
// 入れる先が無いか子を持てない・紙に収まらない・ほかの形を動かすことになる（crowd が push でない）・空きが無い
export function pasted(catalog: CoreCatalog, page: ItemPage, newId: () => string, args: PasteArgs): Pasted | Declined {
  const ready = readyToPaste(catalog, page, newId, args)
  if (isDeclined(ready)) return ready
  const { parent, size, tryAt } = ready
  const tried = triedAt(catalog, page, {
    parent,
    size,
    at: args.at,
    push: args.crowd === "push",
    what: "they do",
    tryAt,
  })
  if (isDeclined(tried)) return tried
  return { next: tried.next, items: ready.items, at: tried.at }
}

interface ReadyToPaste {
  parent: ShapeParent // 入れる先
  size: Size // 写しの範囲の大きさ
  items: string[] // 貼る根の形の id
  tryAt: (at: Point) => { next: ItemPage; moved: readonly string[] } | null // 範囲の左上を at にして貼ったページと、動いたほかの形。貼れなければ null
}

// 写しを確かめて id を振り直し、場所を決めれば貼れるようにする（場所をいくつも試すときに、確かめを 1 回で済ませる）
function readyToPaste(
  catalog: CoreCatalog,
  page: ItemPage,
  newId: () => string,
  args: Pick<PasteArgs, "parent" | "shapes" | "connectors">,
): ReadyToPaste | Declined {
  if (args.shapes.length === 0) return declined("there are no shapes to paste")
  const labels = args.shapes.map((raw, i) => labelOf(raw, "shape", `shapes[${i}]`))
  const parsed: PlacedShape[] = []
  for (const [i, raw] of args.shapes.entries()) {
    const shape = parsedTree(catalog, page, raw, labels[i] ?? `shapes[${i}]`)
    if (isDeclined(shape)) return shape
    parsed.push(shape)
  }
  const connectors: PlacedConnector[] = []
  for (const [i, raw] of (args.connectors ?? []).entries()) {
    const line = parsedConnector(catalog, page, raw, labelOf(raw, "line", `connectors[${i}]`))
    if (isDeclined(line)) return line
    connectors.push(line)
  }
  // 線の両端は、写した形の中の形
  const inside = new Set(parsed.flatMap(shapeIds))
  for (const c of connectors) {
    const outside = [c.from, c.to].find(end => !inside.has(end))
    if (outside !== undefined) return declined(`line ${c.id} joins ${outside}, which is not among the pasted shapes`)
  }
  const copy = renewedIds(catalog, page, { shapes: parsed, connectors }, newId)
  const box = boxOf(catalog, copy.shapes)
  const parent: ShapeParent = args.parent ?? PAGE_ITSELF // アクションの引数の null と無しは、ページそのもの
  if (!box) {
    const unsized = copy.shapes.findIndex(s => placedSize(catalog, s) === NO_SIZE)
    return declined(`${labels[unsized] ?? "a shape"} has no size to place`)
  }
  const holds = holdsChildren(catalog, page, parent)
  if (holds !== HOLDS_CHILDREN) return holds
  const grows = new Set(parent === PAGE_ITSELF ? [] : [parent, ...ancestorsOf(page, parent)])
  const tryAt = (at: Point) => {
    let placed: ItemPage | typeof CANNOT_PLACE = page
    for (const s of copy.shapes) {
      const to = { x: at.x + s.x - box.origin.x, y: at.y + s.y - box.origin.y }
      if (placed === CANNOT_PLACE) break
      placed =
        parent === PAGE_ITSELF
          ? placeItem(catalog, placed, { ...s, ...to })
          : placeChild(catalog, placed, parent, { ...s, ...to }, to)
    }
    if (placed === CANNOT_PLACE) return null
    const pasted = placed
    if (!copy.shapes.every(s => findShape(pasted, s.id) !== NO_ITEM)) return null
    const withLines = { ...placed, items: [...pageItemsOf(placed), ...copy.connectors] }
    return { next: withLines, moved: movedShapes(catalog, page, placed, new Set(), grows) }
  }
  return { parent, size: box.size, items: copy.shapes.map(s => s.id), tryAt }
}

// 貼る場所 asked（写しの範囲の左上）に収まらないときの、収まる一番近い場所。asked に貼れるならそこ。
// 入れる先の最初の空きへ向けて 1px ずつ寄せる（stepToward）。どこにも貼れなければ null
export function nearestPaste(
  catalog: CoreCatalog,
  page: ItemPage,
  clip: Clip,
  parent: ShapeParent,
  asked: Point,
): Point | null {
  const size = clipSize(catalog, clip)
  if (!size) return null
  let n = 0
  const ready = readyToPaste(catalog, page, () => `fit${n++}`, {
    ...(parent === PAGE_ITSELF ? {} : { parent }),
    shapes: clip.shapes,
    connectors: clip.connectors,
  })
  if (isDeclined(ready)) return null
  const fits = (at: Point) => ready.tryAt(at) !== null
  if (fits(asked)) return asked
  const spot = freeAt(catalog, page, parent, size, fits)
  return spot && stepToward(asked, spot, fits)
}
