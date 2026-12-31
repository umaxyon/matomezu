// 紙のビューが描く形の位置と大きさ: ドラッグ中にずらして描く量、大きさを変えている途中の形、ドラッグでずらした形に合わせて一緒にずらすつなぐものの形。
// データを書き換えず、描く値を返す
import {
  type CoreCatalog,
  findShape,
  type ItemPage,
  NO_ITEM,
  type PlacedShape,
  type Point,
  type Rect,
  type Size,
  walkShapes,
} from "../../../plugin-api"
import { CANNOT_RESIZE, type Edges, figureResized, figureStretchedBy, sizedTo } from "../../base"
import { stretchedBy } from "./items"

// ドラッグ中にアイテム item をずらして描く量（紙の上）。shift はポインタの動いた量（紙の上。ドラッグしていなければ null）、plan は入れ替えを含めたドラッグ中の四角（items.ts の dragging）、dragged は動かしているアイテム
export function shiftedBy(
  item: PlacedShape,
  shift: Point | null,
  plan: ReadonlyMap<string, Rect> | null,
  dragged: readonly string[],
): Point | null {
  if (!shift) return null
  const r = plan?.get(item.id)
  if (r) return r.x !== item.x || r.y !== item.y ? { x: r.x - item.x, y: r.y - item.y } : null
  return dragged.includes(item.id) ? shift : null
}

// 描く形: 下書きを重ねたページ shownPage の形（無ければ placed）。大きさを変えている途中のアイテム（stretching。つかんだ辺と、紙の上で動いた量）は、変えたあとの左上と大きさにする
export function shownShape(
  catalog: CoreCatalog,
  shownPage: ItemPage,
  placed: PlacedShape,
  stretching: { item: string; edges: Edges; by: Point; ratio: boolean } | null,
  paper: Size | null,
): PlacedShape {
  const found = findShape(shownPage, placed.id)
  const item = found === NO_ITEM ? placed : found.shape
  const st = stretching
  if (!st || st.item !== item.id || !paper) return item
  if (st.edges.figure) return figureStretched(catalog, item, st.edges, st.by, st.ratio)
  const to = stretchedBy(catalog, item, st.edges, st.by, paper, st.ratio)
  // 大きさを項目に写す形は、写した項目で描く（w・h を書いても、大きさは項目から決まるため）
  return to !== CANNOT_RESIZE ? { ...sizedTo(catalog, item, to), x: to.x, y: to.y } : item
}

// ページ page の形（子の形も）のうち、ずらして描く形と、その量（shiftOf。ずらさなければ null）
export function slidShapes(page: ItemPage, shiftOf: (item: PlacedShape) => Point | null): Map<string, Point> {
  const slid = new Map<string, Point>()
  for (const { shape } of walkShapes(page)) {
    const by = shiftOf(shape as PlacedShape)
    if (by) slid.set(shape.id, by)
  }
  return slid
}

// ドラッグ中・大きさを変えている間の、形 id の見た目（無ければ undefined）。
// つなぐもののビューが残すよう求めた形（keep。"all" なら求めていない）のほかは薄く。動かす形 dragged は透かし、大きさを変えている形 resizing はそのまま、ほかは薄く。
// 薄くしない形（holds。入る先とその祖先、動かしている形の祖先）は薄くしない。祖先が見た目を持っていれば（above）、子は持たない（濃さを重ねない）
export function dragLook(
  id: string,
  s: {
    keep: ReadonlySet<string> | "all"
    dragged: readonly string[]
    resizing: string | null
    above: boolean
    holds: boolean
  },
): "lifted" | "faded" | undefined {
  const wanted =
    s.keep !== "all"
      ? s.keep.has(id)
        ? undefined
        : "faded"
      : s.dragged.length > 0
        ? s.dragged.includes(id)
          ? "lifted"
          : "faded"
        : s.resizing && id !== s.resizing
          ? "faded"
          : undefined
  return s.above || (wanted === "faded" && s.holds) ? undefined : wanted
}

// ピクトの角 corner をつかんで紙の上で by だけ動かした形（ピクトの大きさを変える。ratio なら幅と高さの比を保つ。変えられなければ item のまま）
export function figureStretched(
  catalog: CoreCatalog,
  item: PlacedShape,
  corner: Edges,
  by: Point,
  ratio = false,
): PlacedShape {
  const size = figureStretchedBy(catalog, item, corner, by, ratio)
  if (size === CANNOT_RESIZE) return item
  const next = figureResized(catalog, item, size, corner)
  return next === CANNOT_RESIZE ? item : next
}
