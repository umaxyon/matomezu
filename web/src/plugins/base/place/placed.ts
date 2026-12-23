// 置いた形の大きさ・四角・つながる範囲と、つなぐものの間隔と整え（base の置く計算が使う。ほかのプラグインも使う）。
// 形とつなぐものの定義オブジェクトに、ここで読むフィールドとメソッドを書き足す（定義オブジェクトの拡張ポイント）
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ConnectorData, ShapeData, ShapeItemDef } from "../../../core/def/item"
import type { Point, Rect, Size } from "../../../core/geom"
import {
  byConnector,
  connectorDef,
  type ItemPage,
  isShape,
  PAGE_ITSELF,
  type PlacedConnector,
  type PlacedItem,
  type PlacedShape,
  pageItemsOf,
  type ShapeParent,
  shapesOf,
  walkShapes,
} from "../../../core/placed"
import type { SettingReader } from "../book-settings"
import { type Outline, outlinePortInset } from "../outline/outline"
import type { Align } from "../text/text-fields"
import type { Gap } from "./push"

// つなぎ口: つなぐもの（線）が、形のどこにつながるか。書かなければ、形の四角のふち全体
export interface Ports {
  midpoints?: boolean // 辺の真ん中だけにつなぐ（ひし形の頂点のように、辺の途中が形の外になる形）
  // 大きさ size の形の輪郭。あれば、つながる範囲を輪郭に合わせて縮める（base の outlinePortInset。
  // 平行四辺形の左右や星の下のように、四角の辺の真ん中が輪郭の外になる形）
  outline?(size: Size): Outline
  // 大きさ size の形の、線の端がつながる点（形の左上から）。あれば、行（接点パート）でない端はこの点のどれかにだけつなぐ
  points?(size: Size): readonly Point[]
}

// 接点パート: 線の端が指せる、形の中身の 1 つ（クラスの箱の行など）。形の上からの帯で、線はその左右のうち相手のいる側につながる
export interface PortPart {
  id: string // 中身の id（線の exitPart・enterPart が指す）
  y: number // 帯の上（形の上から）
  h: number // 帯の高さ
}

// ピクトを持つ形のピクト（形の定義の figureOf）
// ピクトのつなぎ口は、形のつなぎ口（ports・portsOf）
export interface Figure {
  rect: Rect // 形の左上から
  align: Align // ピクトと字の寄せ（ピクトの大きさを変えるとき、寄せた側の端を保つ。真ん中なら真ん中）
}

// ピクトの四角 rect（形の左上から）を、形の左上 at からの紙の上の四角にしたもの
export const figureAt = (rect: Rect, at: { x: number; y: number }): Rect => ({
  ...rect,
  x: at.x + rect.x,
  y: at.y + rect.y,
})

// 形のつながる範囲（紙の座標）: つなぎ口で縮めた四角と、辺の真ん中だけにつなぐか
export interface PortArea extends Rect {
  midpoints?: boolean
  ancestors?: readonly string[] // この形を中に持つ形の id（親から順に。つなぐものは、端の形の先祖を避けない）
  // ピクトを持つ形（定義の figureOf）の、ピクトのつながる範囲（紙の座標）。PortArea 自身は枠（形の四角）で、押し合い・避け・重なりは枠で見る
  figure?: FigureArea
  points?: Point[] // 線の端がつながる決まった点（紙の座標。つなぎ口の points）
  parts?: PortPart[] // 接点パート（y は紙の座標。形の定義の partsOf）
  textRects?: Rect[] // ほかの形を中に持つ形と、ピクトを持つ形の、文字の在る所（紙の座標。形の定義の partRectsOf）。つなぐ線は、端の形とその先祖のここを避ける
}

// ピクトのつながる範囲: ピクトのつなぎ口で縮めた四角と、辺の真ん中だけにつなぐか
interface FigureArea extends Rect {
  midpoints?: boolean
}

declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    ports?: Ports // つなぎ口（無ければ、四角のふち全体）
    portsOf?(item: D): Ports // 置いた形のデータで変わるつなぎ口（あれば ports より先に使う）
    // 大きさ size に置いた形の、接点パート（線の端が指せる中身。上から順）。書いた形は、線の端を中身の左右につなげる
    partsOf?(item: D, size: Size): readonly PortPart[]
    // 置いたアイテムの大きさ（w・h が無ければ、項目から決まる幅と高さ）。無ければ置いたときの w・h、それも無ければ size
    sizeOf?(item: D): Size
    // 求めた大きさ size を、項目に写した形（sizeOf の逆。大きさが項目から決まる形が、大きさを変えられるようにするとき書く。
    // 取れる中で一番近い大きさになる項目を返す）。書いた形は、押されても縮まない
    resizedTo?(item: D, size: Size): D
    // ピクトを持つ形（シェイプ・字を外に出した形）の、ピクトの四角（形の左上から）とピクトのつなぎ口（無ければピクトの四角のふち全体）。
    // 書いた形は、線の端をピクトか枠（形の四角）につなぐ
    figureOf?(item: D): Figure | typeof NO_FIGURE
    // ピクトの大きさを size にした形（figureOf を書いた形が、ピクトの大きさを変えられるようにするとき書く。取れる中で一番近い大きさにする）
    resizedFigure?(item: D, size: Size): D
    // 項目を変えたあとと置くときに形を整えるメソッド（紙とスライドの、項目を変えるアクションと、紙の item-place が通す。settledShape）。before は変える前の形（置くときは無い）。
    // 無ければ、データに持つ w・h を sizeOf の大きさに写す
    settle?(item: D, before?: D): D
    // 子の形を持つ形の、子の領域の左上（形の左上から。キャプションや本文の下など）。無ければ左と上から NEST_PADDING
    childOrigin?(item: D): Point
    // 子の形を持つ形の、子の領域の下に空ける高さ（キャプションや本文を底に置くときなど）。無ければ NEST_PADDING
    childBottom?(item: D): number
    // 縁に付ける形が避ける所（親の左上から）。無ければ縁のどこでもよい
    edgeObstacles?(item: D, size: Size): readonly Rect[]
    // 大きさを変えられる向き（紙とスライドのつまみと、大きさを変えるアクションが読む）: "width" なら幅だけ（高さは中身から決まる形。つかめるのは左右の辺だけで、高さは置いた大きさのまま）。
    // "ratio" なら幅と高さの比を保つ（つかめるのは角だけ。高さは幅から決まる）。無ければ幅も高さも。
    // 置いた所で変える形は、紙の上（items）とスライドの並び（slide。スライドと背景）ごとに書く（書かない所は幅も高さも）
    stretch?: Stretch | { readonly [where in StretchWhere]?: Stretch }
    // 置くときの項目: 置く並び lineup（同じページの紙の形か、スライドの並び）を見て、書いた項目 props を整えた項目
    // （番号の丸の次の番号など）。置くアクション（紙の item-place・スライドの slide-place）が、項目を読んだあとに通す。写しを貼るときは通さない
    startProps?(props: D["props"], lineup: readonly ShapeData[]): D["props"]
    // 紙の置く道具で置き先を試し、点線の影を描くのに使う項目（追加のダイアログで決める前の物）。項目の既定だけでは置けない形が書く。ページには書かない
    placingProps?: Readonly<Record<string, unknown>>
  }
  interface ConnectorItemExtras<D extends ConnectorData = ConnectorData> {
    gaps?(lines: readonly D[], base: Gap): Gap // つないだ組の間隔の下限（base に重ねる）
    // 形が変わったあとの整え。areas は形のつながる範囲、setting はそのページで効いている設定の値（設定の定義の id から）
    tidy?(lines: readonly D[], areas: ReadonlyMap<string, PortArea>, setting: SettingReader): D[]
  }
}

// 大きさを変えられる向き（both は幅も高さも）
export type Stretch = "width" | "ratio"
export const STRETCH_BOTH = "both"

// 形を置いた所: 紙の上（items）か、スライドの並び（slide。スライドのページと背景）
export type StretchWhere = "items" | "slide"

// アイテム item を where に置いたときの、大きさを変えられる向き（表に無いアイテムは both）
export function stretchOf(catalog: CoreCatalog, item: string, where: StretchWhere): Stretch | typeof STRETCH_BOTH {
  const def = shapeDefOf(catalog, item)
  const stretch = def !== NO_SHAPE_DEF ? def.stretch : undefined
  return (typeof stretch === "object" ? stretch[where] : stretch) ?? STRETCH_BOTH
}

// 形のビューに渡す中身: 形の定義の content に宣言したフィールドの名前 → その値（紙の上の形も、スライドの並びの形も）
export function shapeContentOf(catalog: CoreCatalog, shape: PlacedShape): Readonly<Record<string, unknown>> {
  const def = shapeDefOf(catalog, shape.item)
  const fields = Object.keys((def !== NO_SHAPE_DEF && def.content) || {})
  return Object.fromEntries(fields.map(k => [k, (shape as Record<string, unknown>)[k]]))
}

// 置こうとしているアイテムの左上を、ポインタから左上へこれだけ離す（画面の px。紙もスライドも、押すと置く所はここ）
export const PLACE_OFFSET: Point = { x: 16, y: 12 }

// 機能台帳に無いアイテム（プラグインを外したなど）の形の大きさ（データに w・h が無いとき）
const UNKNOWN_SIZE: Size = { w: 64, h: 64 }

// 形の定義が無い（機能台帳に無いか、形でないアイテム）
export const NO_SHAPE_DEF = "none"

// 置いた形の定義（表に無い形は NO_SHAPE_DEF）
export function shapeDefOf(catalog: CoreCatalog, item: string): ShapeItemDef | typeof NO_SHAPE_DEF {
  const def = catalog.items.get(item)
  return def?.kind === "shape" ? def : NO_SHAPE_DEF
}

// 大きさが無い（形でないアイテム・大きさを変えられないアイテム）
export const NO_SIZE = "none"

// ピクトと字を分けて持たない（figureOf。形の定義が書いていても、置いた形ごとに持たないことがある）
export const NO_FIGURE = "none"

// 子の形を持つ形の、右と下の端から子までの間（下は、形が childBottom で変えられる）
export const NEST_PADDING = 8

// 置いた形の大きさ（機能台帳に無いアイテムは、データの w・h か UNKNOWN_SIZE。形でないアイテムは NO_SIZE）。
// 子の形を持つ形は、自分の大きさ（w・h は下限）と、子がみな入る大きさ（childrenSize）の大きい方
export function placedSize(catalog: CoreCatalog, item: PlacedShape): Size | typeof NO_SIZE {
  if (!catalog.items.has(item.item)) return { w: item.w ?? UNKNOWN_SIZE.w, h: item.h ?? UNKNOWN_SIZE.h }
  const def = shapeDefOf(catalog, item.item)
  if (def === NO_SHAPE_DEF) return NO_SIZE
  const own = def.sizeOf?.(item as ShapeData) ?? { w: item.w ?? def.size.w, h: item.h ?? def.size.h }
  const children = childrenSize(catalog, item)
  return children ? { w: Math.max(own.w, children.w), h: Math.max(own.h, children.h) } : own
}

// 子の形を持つ形の、子がみな入る大きさ（子の右と下に間を取る。子を持たない形は null）。縮めても、これより小さくは描かない
export function childrenSize(catalog: CoreCatalog, item: PlacedShape): Size | null {
  const def = shapeDefOf(catalog, item.item)
  if (def === NO_SHAPE_DEF || !def.capabilities.includes("nests") || !item.shapes) return null
  const bottom = def.childBottom?.(item as ShapeData) ?? NEST_PADDING
  return item.shapes.reduce<Size>(
    (size, child) => {
      if (child.edgeAttachment) return size
      const c = placedSize(catalog, child as PlacedShape)
      if (c === NO_SIZE) return size
      return { w: Math.max(size.w, child.x + c.w + NEST_PADDING), h: Math.max(size.h, child.y + c.h + bottom) }
    },
    { w: 0, h: 0 },
  )
}

// ページの形の四角（大きさの分からない形は入れない。子の形は入れない）
export function rectsOf(catalog: CoreCatalog, page: ItemPage): Map<string, Rect> {
  const rects = new Map<string, Rect>()
  for (const i of shapesOf(page)) {
    const size = placedSize(catalog, i)
    if (size !== NO_SIZE) rects.set(i.id, { x: i.x, y: i.y, ...size })
  }
  return rects
}

// ページの形の四角を、子の形まで（紙の上の位置。大きさの分からない形は入れない）
export function allRectsOf(catalog: CoreCatalog, page: ItemPage): Map<string, Rect> {
  const rects = new Map<string, Rect>()
  for (const { shape, at } of walkShapes(page)) {
    const size = placedSize(catalog, shape)
    if (size !== NO_SIZE) rects.set(shape.id, { ...at, ...size })
  }
  return rects
}

// アイテム item を、並び lineup に項目 props で置くときの項目（定義の startProps。無ければ props のまま）
export function startPropsOf<P>(catalog: CoreCatalog, item: string, props: P, lineup: readonly ShapeData[]): P {
  const def = shapeDefOf(catalog, item)
  return def !== NO_SHAPE_DEF && def.startProps ? (def.startProps(props as never, lineup) as P) : props
}

// 置いた形 item のつなぎ口（形の定義の portsOf があればそれ、無ければ ports）
function portsOf(catalog: CoreCatalog, item: PlacedShape): Ports | undefined {
  const def = shapeDefOf(catalog, item.item)
  if (def === NO_SHAPE_DEF) return undefined
  return def.portsOf ? def.portsOf(item as ShapeData) : def.ports
}

// ページの形のつながる範囲: 形の四角 rects（無ければ子の形までの、紙の上の位置と大きさ）を、形の定義のつなぎ口で縮めたもの。
// 機能台帳に無い形は、四角のふち全体
export function portAreasOf(
  catalog: CoreCatalog,
  page: ItemPage,
  rects: ReadonlyMap<string, Rect> = allRectsOf(catalog, page),
): Map<string, PortArea> {
  const walked = walkShapes(page)
  const items = new Map(walked.map(({ shape }) => [shape.id, shape]))
  const parents = new Map<string, ShapeParent>(walked.map(({ shape, parent }) => [shape.id, parent]))
  const ancestorsOf = (id: string): string[] => {
    const parent = parents.get(id)
    return parent !== undefined && parent !== PAGE_ITSELF ? [parent, ...ancestorsOf(parent)] : []
  }
  const holders = new Set([...parents.values()].filter((p): p is string => p !== PAGE_ITSELF))
  const areas = new Map<string, PortArea>()
  for (const [id, r] of rects) {
    const item = items.get(id)
    const figure = item ? shapeFigureOf(catalog, item) : NO_FIGURE
    const ancestors = ancestorsOf(id)
    const ports = item && figure === NO_FIGURE ? portsOf(catalog, item) : undefined
    const parts = item ? partsAt(catalog, item, r) : []
    const textRects = item && (holders.has(id) || figure !== NO_FIGURE) ? textsAt(catalog, item, r) : []
    // ピクトを持つ形は、つなぎ口（輪郭）をピクトに当て、枠はふち全体
    areas.set(id, {
      ...portArea(r, ports),
      ...(ancestors.length > 0 ? { ancestors } : {}),
      ...(ports?.points ? { points: ports.points({ w: r.w, h: r.h }).map(p => ({ x: r.x + p.x, y: r.y + p.y })) } : {}),
      ...(parts.length > 0 ? { parts } : {}),
      ...(textRects.length > 0 ? { textRects } : {}),
      ...(figure !== NO_FIGURE
        ? {
            figure: portArea(figureAt(figure.rect, r), item ? portsOf(catalog, item) : undefined),
          }
        : {}),
    })
  }
  return areas
}

// 四角 r（紙の座標）に置いた形 item の接点パート（y は紙の座標。形の定義の partsOf。書いていない形は無し）
function partsAt(catalog: CoreCatalog, item: PlacedShape, r: Rect): PortPart[] {
  const def = shapeDefOf(catalog, item.item)
  if (def === NO_SHAPE_DEF || !def.partsOf) return []
  return def.partsOf(item as ShapeData, { w: r.w, h: r.h }).map(p => ({ ...p, y: r.y + p.y }))
}

// 四角 r（紙の座標）に置いた形 item の、文字の在る所（紙の座標）
function textsAt(catalog: CoreCatalog, item: PlacedShape, r: Rect): Rect[] {
  const def = shapeDefOf(catalog, item.item)
  if (def === NO_SHAPE_DEF || !def.partRectsOf) return []
  return def
    .partRectsOf(item as ShapeData, { w: r.w, h: r.h })
    .map(p => ({ ...p.rect, x: r.x + p.rect.x, y: r.y + p.rect.y }))
}

// 四角 r（紙の座標）を、つなぎ口 ports で縮めたつながる範囲
function portArea(r: Rect, ports: Ports | undefined): FigureArea {
  const inset = ports?.outline ? outlinePortInset(ports.outline({ w: r.w, h: r.h })) : undefined
  return {
    x: r.x + (inset?.left ?? 0),
    y: r.y + (inset?.top ?? 0),
    w: Math.max(1, r.w - (inset ? inset.left + inset.right : 0)),
    h: Math.max(1, r.h - (inset ? inset.top + inset.bottom : 0)),
    midpoints: ports?.midpoints ?? false,
  }
}

// 置いた形 item のピクト（形の定義の figureOf。ピクトと字を分けて持たない形は NO_FIGURE）
export function shapeFigureOf(catalog: CoreCatalog, item: PlacedShape): Figure | typeof NO_FIGURE {
  const def = shapeDefOf(catalog, item.item)
  return def !== NO_SHAPE_DEF && def.figureOf ? def.figureOf(item as ShapeData) : NO_FIGURE
}

// 置いた形 item のピクトの大きさを変えられるか（ピクトを持ち、定義が resizedFigure を書いている）
export function figureResizable(catalog: CoreCatalog, item: PlacedShape): boolean {
  const def = shapeDefOf(catalog, item.item)
  return def !== NO_SHAPE_DEF && def.resizedFigure !== undefined && shapeFigureOf(catalog, item) !== NO_FIGURE
}

// ページの、2 つの形の組の間隔の下限: base に、つなぐものの定義の間隔（gaps）を順に重ねる
export function connectorGaps(catalog: CoreCatalog, page: ItemPage, base: Gap): Gap {
  return byConnector(catalog, page).reduce<Gap>(
    (gap, [def, list]) => def.gaps?.(list as ConnectorData[], gap) ?? gap,
    base,
  )
}

// 形が変わったあとのページ: 端の形が無くなったつなぐものを消し、残りにつなぐものの定義の整え（tidy）を全部かける。
// setting はそのページで効いている設定の値。変わらなければそのまま
export function tidyConnectors<P extends ItemPage>(catalog: CoreCatalog, page: P, setting: SettingReader): P {
  const groups = byConnector(catalog, page)
  if (groups.length === 0) return page
  const areas = portAreasOf(catalog, page)
  const shapes = new Set(walkShapes(page).map(({ shape }) => shape.id))
  const tidy = new Map<string, PlacedConnector>()
  for (const [def, all] of groups) {
    const list = all.filter(c => shapes.has(c.from) && shapes.has(c.to))
    const next = def.tidy ? def.tidy(list as ConnectorData[], areas, setting) : list
    for (const c of next) tidy.set(c.id, c as PlacedConnector)
  }
  const now = pageItemsOf(page)
  const items = now.flatMap((i): PlacedItem[] => {
    if (isShape(i) || !connectorDef(catalog, i.item)) return [i]
    const c = tidy.get(i.id)
    return c ? [c] : []
  })
  return items.length === now.length && items.every((i, k) => i === now[k]) ? page : { ...page, items }
}

export function edgeObstacles(catalog: CoreCatalog, parent: ShapeData): readonly Rect[] {
  const def = shapeDefOf(catalog, parent.item)
  if (def === NO_SHAPE_DEF || !def.edgeObstacles) return []
  const size = placedSize(catalog, parent as PlacedShape)
  return size === NO_SIZE ? [] : def.edgeObstacles(parent, size)
}
