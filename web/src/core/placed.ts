// ページに置いたアイテムのデータ: 外枠（形は id・左上・大きさ・子の形、つなぐものは id・つなぐ相手）と、アイテムの項目と中身。
// 外枠は kind ごとにここで決め、アイテムの定義は項目と中身のフィールドだけを持つ。ページの形は、ページのタイプが選んだアイテムから機能台帳が組み立てる（core-catalog.ts）。
// 関係の決まりは、ページのつなぐもの（線）の定義が持つものを全部かける（形が変わったあとの整えは base の place/placed.ts）
import { z } from "zod"
import type { ItemTable } from "./catalog"
import type { CoreCatalog } from "./core-catalog"
import type { ConnectorData, ConnectorItemDef, ItemDef, ShapeData, ShapeItemDef } from "./def/item"
import { type PageTypeDef, slideScaledOf } from "./def/page-type"
import type { Point } from "./geom"
import { idsIn } from "./ids"
import type { Page } from "./schema/page"

// 子の形の形を渡されないときの子の形: id・item・位置だけを確かめ、ほかのフィールドはそのまま残す
const LOOSE_SHAPE = z.looseObject({ id: z.string().min(1), item: z.string().min(1), x: z.number(), y: z.number() })

// 置いた形のデータの形。フィールドの並びは id・x・y・item・w・h・scale・props・中身・子の形（shapes）。
// 子の形の並びを持てるのはケイパビリティ nests のある形だけで、空の並びは持たない。child は子の形 1 つの形（ブックの形を組み立てるときに、タイプが選んだ形を渡す）。
// 拡大率（scale）を持つのは、scaled の形（slide に置いた、中身ごと拡大して描く形。slideShapeSchema が渡す）だけ
export function shapeSchema(
  def: ShapeItemDef,
  child: z.ZodType = LOOSE_SHAPE,
  scaled = false,
  edge = false,
): z.ZodObject {
  const len = (min: number | undefined) => (min === undefined ? z.number() : z.number().min(min)).optional()
  return z.strictObject({
    id: z.string().min(1),
    x: z.number(),
    y: z.number(),
    item: z.literal(def.id),
    w: len(def.min?.w),
    h: len(def.min?.h),
    ...(edge && !def.capabilities.includes("nests")
      ? {
          edgeAttachment: z
            .strictObject({ side: z.enum(["top", "right", "bottom", "left"]), ratio: z.number().min(0).max(1) })
            .optional(),
        }
      : {}),
    ...(scaled ? { scale: z.number().positive() } : {}),
    props: def.props,
    ...contentFieldsOf(def),
    ...(def.capabilities.includes("nests") ? { shapes: z.array(child).min(1).optional() } : {}),
  })
}

// 形の定義 def の中身のフィールドの形（どれも書かなくてよい）
const contentFieldsOf = (def: Pick<ShapeItemDef, "content">): Record<string, z.ZodType> =>
  Object.fromEntries(Object.entries(def.content ?? {}).map(([k, v]) => [k, v.optional()]))

// 形の定義 def の中身（content のフィールドの全部）の形
export const contentSchema = (def: Pick<ShapeItemDef, "content">): z.ZodObject => z.strictObject(contentFieldsOf(def))

// 置いたつなぐもののデータの形。フィールドの並びは id・item・from・to・props
export function connectorSchema(def: ConnectorItemDef): z.ZodObject {
  return z.strictObject({
    id: z.string().min(1),
    item: z.literal(def.id),
    from: z.string().min(1), // 始点の形の id
    to: z.string().min(1), // 終点の形の id（from と同じなら自分に戻る）
    props: def.props,
  })
}

export const placedSchema = (def: ItemDef, child?: z.ZodType): z.ZodObject =>
  def.kind === "shape" ? shapeSchema(def, child) : connectorSchema(def)

// ページのタイプ type の slide に置いた形のデータの形（タイプの slide.scaled の形は、拡大率を持つ）
export const slideShapeSchema = (type: PageTypeDef, def: ShapeItemDef): z.ZodObject =>
  shapeSchema(def, LOOSE_SHAPE, slideScaledOf(type, def.id) !== undefined)

// アイテム K を置いたデータの型
type ContentData<D> = D extends { content?: infer C }
  ? { [K in keyof NonNullable<C>]?: NonNullable<C>[K] extends z.ZodType ? z.output<NonNullable<C>[K]> : never }
  : object
type PropsOf<D> = D extends { props: infer P extends z.ZodType } ? z.output<P> : never
export type PlacedOf<K extends string> = K extends keyof ItemTable
  ? ItemTable[K] extends { kind: "shape" }
    ? Omit<ShapeData<PropsOf<ItemTable[K]>>, "item"> & { item: K } & ContentData<ItemTable[K]>
    : Omit<ConnectorData<PropsOf<ItemTable[K]>>, "item"> & { item: K }
  : never
// 表のどのアイテムかを置いたデータ
export type PlacedItem = PlacedOf<keyof ItemTable & string>
export type PlacedShape = Extract<PlacedItem, { x: number }>
export type PlacedConnector = Exclude<PlacedItem, { x: number }>

// アイテムを置くページ（ページの形に、置いたアイテムの並び。重ねの順）
// slide は、slide を持つタイプのページが持つ、形だけの並び（重ねの順。items とは別で、押し合わず、つながない）
export type ItemPage = Page & { items?: readonly PlacedItem[]; slide?: readonly PlacedShape[] }

export const connectorDef = (catalog: CoreCatalog, item: string): ConnectorItemDef | null => {
  const def = catalog.items.get(item)
  return def?.kind === "connector" ? def : null
}

export const pageItemsOf = (page: ItemPage): readonly PlacedItem[] => page.items ?? []
export const slideOf = (page: ItemPage): readonly PlacedShape[] => page.slide ?? []
export const isShape = (item: PlacedItem): item is PlacedShape => "x" in item
// ページの形（重ねの順）
export const shapesOf = (page: ItemPage): PlacedShape[] => pageItemsOf(page).filter(isShape)
// ページのつなぐもの
export const connectorsOf = (page: ItemPage): PlacedConnector[] =>
  pageItemsOf(page).filter((i): i is PlacedConnector => !isShape(i))

// 形がページの上にじかにあるときの、親の値（親はページそのもの。形の id はどんな文字列にもなるので、文字列でない定数）
export const PAGE_ITSELF: unique symbol = Symbol("page itself")
// 形の親: 親の形の id か、ページそのもの（PAGE_ITSELF）
export type ShapeParent = string | typeof PAGE_ITSELF

// 子までたどった形: 形と、親（ページの形は PAGE_ITSELF）と、紙の上の左上
export interface ShapeOnPage {
  shape: PlacedShape
  parent: ShapeParent
  at: Point
}

// ページの形を子まで深さごとにたどる（親の次にその子孫。描く順）
export function walkShapes(page: ItemPage): ShapeOnPage[] {
  const walk = (shapes: readonly ShapeData[], parent: ShapeParent, origin: Point): ShapeOnPage[] =>
    shapes.flatMap(shape => {
      const at = { x: origin.x + shape.x, y: origin.y + shape.y }
      return [{ shape: shape as PlacedShape, parent, at }, ...walk(shape.shapes ?? [], shape.id, at)]
    })
  return walk(shapesOf(page), PAGE_ITSELF, { x: 0, y: 0 })
}

// アイテムが無いときの値（ページに id のアイテムが無い）
export const NO_ITEM = "none"

// ページのアイテムの並びごとの、形の id → 形（線を引く・つなげる先を探すなどで、同じページの形を何度も探すため）
const shapesById = new WeakMap<readonly PlacedItem[], ReadonlyMap<string, ShapeOnPage>>()

// ページの中のどの深さの形も、id で探す（無ければ NO_ITEM）。同じ id の形が 2 つあれば、描く順で先の物
export function findShape(page: ItemPage, id: string): ShapeOnPage | typeof NO_ITEM {
  const items = pageItemsOf(page)
  let byId = shapesById.get(items)
  if (!byId) {
    const made = new Map<string, ShapeOnPage>()
    for (const s of walkShapes(page)) if (!made.has(s.shape.id)) made.set(s.shape.id, s)
    byId = made
    shapesById.set(items, byId)
  }
  return byId.get(id) ?? NO_ITEM
}

// id の形を f の返す形に置き換えたページ（どの深さでも。f が NO_ITEM を返せば子孫ごと除く）。形が無ければ NO_ITEM
export function replaceShape(
  page: ItemPage,
  id: string,
  f: (shape: PlacedShape) => PlacedShape | typeof NO_ITEM,
): ItemPage | typeof NO_ITEM {
  const items = replaceIn(pageItemsOf(page), id, f)
  return items ? { ...page, items } : NO_ITEM
}

// 並びの中の id の形を置き換えた並び（子の並びもたどる。子の並びが空になれば shapes を持たない）。無ければ null
function replaceIn<T extends { id: string }>(
  list: readonly T[],
  id: string,
  f: (shape: PlacedShape) => PlacedShape | typeof NO_ITEM,
): T[] | null {
  for (const [i, item] of list.entries()) {
    if (!("x" in item)) continue
    const shape = item as unknown as ShapeData
    if (shape.id === id) {
      const next = f(shape as PlacedShape)
      return [...list.slice(0, i), ...(next !== NO_ITEM ? [next as unknown as T] : []), ...list.slice(i + 1)]
    }
    const shapes = shape.shapes && replaceIn(shape.shapes, id, f)
    if (!shapes) continue
    const { shapes: _, ...rest } = shape
    const changed = (shapes.length > 0 ? { ...rest, shapes } : rest) as unknown as T
    return [...list.slice(0, i), changed, ...list.slice(i + 1)]
  }
  return null
}

// つなぐものを種類ごとに分ける（表に無いものは入れない）
export function byConnector(catalog: CoreCatalog, page: ItemPage): [ConnectorItemDef, PlacedConnector[]][] {
  const groups = new Map<string, PlacedConnector[]>()
  for (const c of connectorsOf(page)) {
    const list = groups.get(c.item)
    if (list) list.push(c)
    else groups.set(c.item, [c])
  }
  return [...groups].flatMap(([id, list]) => {
    const def = connectorDef(catalog, id)
    return def ? [[def, list] as [ConnectorItemDef, PlacedConnector[]]] : []
  })
}

// 形 shape が、つなげる形（connectable）か。機能台帳に無い形は、何ができるか分からないので、つなげる物として扱う（前につないだ線のあるブックを読めるように）
export const isConnectable = (catalog: CoreCatalog, shape: PlacedShape): boolean => {
  const def = catalog.items.get(shape.item)
  return def ? def.capabilities.includes("connectable") : true
}

// つなぐもの def が、形の種類で見て、形 from から形 to へつなげるか（定義の connects。書いていなければ、どちらも connectable の形か）。
// 機能台帳に無い形は、つなげる物として扱う
export function connectsShapes(
  catalog: CoreCatalog,
  def: ConnectorItemDef,
  from: PlacedShape,
  to: PlacedShape,
): boolean {
  if (!def.connects) return isConnectable(catalog, from) && isConnectable(catalog, to)
  const [a, b] = [catalog.items.get(from.item), catalog.items.get(to.item)]
  return a?.kind !== "shape" || b?.kind !== "shape" || def.connects(a, b)
}

// ページが、どのタイプのページにもかかる決まりを守っているか: ページの中の物の id が重ならない・つなぐもの（機能台帳にあるもの）の端が同じページの形を指す・
// つなぐものの定義の決まり（connects・holds）を全部守る
export const pageHolds = (catalog: CoreCatalog, page: ItemPage): boolean =>
  idsDistinctIn(page) && connectorEndsHold(catalog, page) && brokenConnectors(catalog, page).length === 0

// ページの中の物（どの深さの形・つなぐもの・形の中身・ページのフィールドの中の物）の id が重ならないか（ページの id は数えない）
function idsDistinctIn(page: ItemPage): boolean {
  const { id: _page, ...content } = page
  const ids = idsIn(content)
  return new Set(ids).size === ids.length
}

// つなぐもの（機能台帳にあるもの）の端が、どちらも同じページのどの深さかの形を指すか（機能台帳に無いつなぐものは、端の作りが分からないので見ない）
function connectorEndsHold(catalog: CoreCatalog, page: ItemPage): boolean {
  const groups = byConnector(catalog, page)
  if (groups.length === 0) return true
  const shapes = new Set(walkShapes(page).map(s => s.shape.id))
  return groups.every(([, list]) => list.every(c => shapes.has(c.from) && shapes.has(c.to)))
}

// ページで、相手の種類の決まり（connects）か関係の決まり（holds）を守っていないつなぐものの定義。形は、ページを 1 回たどって集める
export function brokenConnectors(catalog: CoreCatalog, page: ItemPage): ConnectorItemDef[] {
  const groups = byConnector(catalog, page)
  if (groups.length === 0) return []
  const shapes = new Map(walkShapes(page).map(s => [s.shape.id, s.shape]))
  const connectable = (id: string) => {
    const shape = shapes.get(id)
    return shape !== undefined && isConnectable(catalog, shape)
  }
  // 端の形が無い線は、端の確かめ（connectorEndsHold）が断る
  const connects = (def: ConnectorItemDef, c: PlacedConnector) => {
    const [from, to] = [shapes.get(c.from), shapes.get(c.to)]
    return !def.connects || !from || !to || connectsShapes(catalog, def, from, to)
  }
  return groups
    .filter(
      ([def, list]) =>
        !list.every(c => connects(def, c)) || !(def.holds?.(list as ConnectorData[], connectable) ?? true),
    )
    .map(([def]) => def)
}

// ページ page の形が描くのに中身を使うページの id（紙の上の形と、形だけの並び〈スライド〉の形を、入れ子ごと。ShapeItemDef の drawsFrom）。
// only を渡せば、その定義の形の分だけ
export function pagesDrawnOn(
  catalog: CoreCatalog,
  page: ItemPage,
  only: (def: ShapeItemDef) => boolean = () => true,
): readonly string[] {
  const shapes = [...walkShapes(page), ...walkShapes({ ...page, items: slideOf(page) })]
  return shapes.flatMap(({ shape }) => {
    const def = catalog.items.get(shape.item)
    return def?.kind === "shape" && only(def) ? (def.drawsFrom?.(shape) ?? []) : []
  })
}
