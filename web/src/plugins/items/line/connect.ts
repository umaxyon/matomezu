// 接点ハンドルから線を引くときの決まり（純粋な関数）: もう 1 本引けるか、引いた線の端の位置。
// 引いた線の始点は接点ハンドルの辺の真ん中、終点は離した所に一番近いふちの点に固定し、終点に矢印を付ける。
// 同じ形で離せば自分に戻る線で、離した所に一番近い角が、自動で選ぶ角と違い、空いていれば、端をその角に固定する（同じなら自動のまま）

import { type CoreCatalog, findShape, type ItemPage, NO_ITEM, type Point, walkShapes } from "../../../plugin-api"
import { isConnectable } from "../../../plugin-api/builtin"
import { endOwners, NO_SHAPE_DEF, type PortArea, type Side, shapeDefOf, sideVertex } from "../../base"
import { drawLines } from "./drawn"
import { nearestAt, pointAt, type Rect } from "./geom"
import type { Head } from "./heads"
import { dropPart } from "./part-ends"
import { areaOn, canConnect, dropOn, type EndOn, endOnProps, holdsFigure, linesOf, type PlacedLine } from "./placed"
import { perimeterAt } from "./route-ends"
import { cornerAt, nearestCorner, perimeter, selfLoop } from "./selfloop"

// ページの形 id（どの深さの形でも）が、線をつなげる形（connectable の形）か
export function connectable(catalog: CoreCatalog, page: ItemPage, id: string): boolean {
  const found = findShape(page, id)
  return found !== NO_ITEM && isConnectable(catalog, found.shape)
}

// 形 id が接点パート（行）を持つ形か（形の定義の partsOf）。行を持つ形は、どの行に落とすかで引ける線が変わるので、落とす先の候補に残す（落としたあとアクションが確かめる）
function hasParts(catalog: CoreCatalog, page: ItemPage, id: string): boolean {
  const found = findShape(page, id)
  if (found === NO_ITEM) return false
  const def = shapeDefOf(catalog, found.shape.item)
  return def !== NO_SHAPE_DEF && def.partsOf !== undefined
}

// 形 from から to へ、もう 1 本線を引けるか（定義の canDraw。行を持つ形なら、どの行に落とすかで決まるので引けるとする）
export const canDrawLine = (catalog: CoreCatalog, page: ItemPage, from: string, to: string): boolean =>
  canConnect(linesOf(page), from, to) || hasParts(catalog, page, from) || hasParts(catalog, page, to)

// 形 r のふちの、点 p に一番近い点の、ふち一周の割合
export function nearestEnd(r: Rect, p: Point): number {
  const ring = perimeter(r)
  return perimeterAt(r, pointAt(ring, nearestAt(ring, p)))
}

// 形 id に自分に戻る線を描くときの項目: 両端のつながる所（落とした点 drop で決める。ピクトを持つ形だけ）と、drop に一番近い角の端の位置（ふち一周の割合）。
// その角が自動で選ぶ角と同じか、ふさがっていれば位置は書かない（端は自由のまま）。
// 角は、線を描くとき（drawLines）と同じ入力で選ぶ: ほかの形（自分を囲む形は除く）と、同じ形の自分に戻る線を除いたほかの線。skip の線は数えない（つなぎ替えている線）
export function loopEndsNear(
  page: ItemPage,
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
  id: string,
  drop: Point,
  skip?: string,
): { exitAt?: number; enterAt?: number; exitOn?: EndOn; enterOn?: EndOn } | null {
  const on = dropOn(rects, id, drop)
  const r = areaOn(rects, id, on)
  if (!r) return null
  const onProps = endOnProps(on, on)
  const lines = linesOf(page).filter(l => l.id !== skip)
  const index = lines.filter(l => l.from === id && l.to === id).length
  const own = endOwners([id], rects)
  const others = [...rects].filter(([k]) => !own.has(k)).map(([, o]) => o)
  const avoid = new Set(lines.filter(l => !(l.from === id && l.to === id)).map(l => l.id))
  const points = drawLines(lines, rects, elbow)
    .filter(l => avoid.has(l.id))
    .map(l => l.points)
  const corner = nearestCorner(r, drop)
  if (selfLoop(r, others, index, points).corner === corner) return onProps
  const ends = cornerAt(r, others, index, points, corner)
  const round = (v: number) => Math.round(v * 1000) / 1000
  return ends ? { exitAt: round(ends.exit), enterAt: round(ends.enter), ...onProps } : onProps
}

// 接点ハンドルから引いた線の項目: 始点は from の side の辺の真ん中、終点は to の、離した所 drop に一番近いふちの点（どちらもふち一周の割合）。終点に矢印。
// ピクトを持つ形では、始点はピクト（接点ハンドルはピクトの周りに出る）、終点は drop で決めたピクトか形の全体につなぎ、それも書く。
// 自分に戻る線は、drop に一番近い角が自動の角と違い、空いていればその角の端の位置（同じ角・ふさがっていれば端は自由）。
// rects は形のつながる範囲、elbow はページの既定が折れ線か
export function drawnLineProps(
  page: ItemPage,
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
  from: string,
  side: Side,
  to: string,
  drop: Point,
): { exitAt?: number; enterAt?: number; exitOn?: EndOn; enterOn?: EndOn; enterPart?: string; endHead: Head } | null {
  // 接点パートを持つ形では、離した所の中身につなぐ
  const part = dropPart(rects, to, drop)
  const exitOn = holdsFigure(rects, from) ? "figure" : undefined
  const enterOn = dropOn(rects, to, drop)
  const a = areaOn(rects, from, exitOn)
  const b = areaOn(rects, to, enterOn)
  if (!a || !b) return null
  if (part !== undefined) return { exitAt: perimeterAt(a, sideVertex(a, side)), enterPart: part, endHead: "arrow" }
  if (from !== to)
    return {
      exitAt: perimeterAt(a, sideVertex(a, side)),
      enterAt: nearestEnd(b, drop),
      ...endOnProps(exitOn, enterOn),
      endHead: "arrow",
    }
  return { ...loopEndsNear(page, rects, elbow, from, drop), endHead: "arrow" }
}

// 線 line の端 end（始点 from か終点 to）をつなぎ替えられる形: もう一方の端と同じページのつなげる形で、今の形でなく、
// つなぎ替えた向きの線がほかに無いもの（もう一方の端の形そのものなら、自分に戻る線になる）
export function reconnectTargets(
  catalog: CoreCatalog,
  page: ItemPage,
  line: PlacedLine,
  end: "from" | "to",
): Set<string> {
  const own = line[end]
  const lines = linesOf(page).filter(l => l.id !== line.id)
  const parts = hasParts(catalog, page, line.from) || hasParts(catalog, page, line.to)
  const free = (id: string) =>
    parts ||
    hasParts(catalog, page, id) ||
    (end === "from" ? canConnect(lines, id, line.to) : canConnect(lines, line.from, id))
  return new Set(
    walkShapes(page)
      .map(s => s.shape.id)
      .filter(id => id !== own && connectable(catalog, page, id) && free(id)),
  )
}
