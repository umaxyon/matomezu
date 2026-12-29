// 接点パートと決まった点を持つ形の、線の端の位置: 接点パートの左右のうち相手のいる側か、決まった点のうち相手に向く点。
// 道筋の計算（route.ts）には、その点のふち一周の割合を固定の端（exitAt・enterAt）として渡す。画面に依存しない純粋な関数
import type { Point } from "../../../plugin-api"
import { type PortArea, type Side, vertexAt } from "../../base"
import { centerOf, pointAt, type Rect } from "./geom"
import { perimeterAt, sideOf } from "./route-ends"
import type { RouteInput } from "./route-shape"
import { perimeter } from "./selfloop"

const dist2 = (p: Point, q: Point): number => (p.x - q.x) ** 2 + (p.y - q.y) ** 2
const nearest = (points: readonly Point[], to: Point): Point =>
  points.reduce((best, p) => (dist2(p, to) < dist2(best, to) ? p : best))

// 範囲 area の接点パート part の、相手 other のいる側の端の点（左右の辺の上で、中身の帯の真ん中の高さ）。その接点パートが無ければ null
export function partPoint(area: PortArea, part: string, other: Rect): Point | null {
  const p = area.parts?.find(x => x.id === part)
  if (!p) return null
  const y = Math.min(area.y + area.h, Math.max(area.y, p.y + p.h / 2))
  return centerOf(other).x < area.x + area.w / 2 ? { x: area.x, y } : { x: area.x + area.w, y }
}

// 範囲 area の決まった点（area.points）のうち、線の端にする点。at（ふち一周の割合）があればそこに一番近い点。
// 無ければ、相手 other と横に離れているなら左右の辺の、縦に離れているなら上下の辺の点のうち、相手の真ん中に一番近い点
function portPoint(area: PortArea, points: readonly Point[], at: number | null, other: Rect): Point {
  if (at != null) return nearest(points, pointAt(perimeter(area), at))
  const c = centerOf(other)
  const gx = Math.max(other.x - (area.x + area.w), area.x - (other.x + other.w))
  const gy = Math.max(other.y - (area.y + area.h), area.y - (other.y + other.h))
  const side = gx >= gy ? (c.x < area.x + area.w / 2 ? "l" : "r") : c.y < area.y + area.h / 2 ? "t" : "b"
  const facing = points.filter(p => sideOf(area, p) === side)
  return nearest(facing.length > 0 ? facing : points, c)
}

// 線の道筋の入力（両端の箱は、接点パートと決まった点を持つ、形のつながる範囲）
export interface LineRouteInput extends RouteInput {
  a: PortArea
  b: PortArea
}

// 端が範囲 area の接点パート part につながるか（その接点パートが無ければ、端は接点パートを書いていないのと同じに置く）
export const holdsPart = (area: PortArea, part: string | undefined): boolean =>
  part !== undefined && (area.parts?.some(p => p.id === part) ?? false)

// 範囲 area の辺 side で、線の端を置ける点（ふち一周の割合）: 決まった点を持つ形はその辺の上の決まった点（その辺に無ければ null）、ほかは辺の真ん中
export function spotOn(area: PortArea, side: Side): number | null {
  if (!area.points || area.points.length === 0) return perimeterAt(area, vertexAt(area, side))
  const p = area.points.find(p => sideOf(area, p) === side)
  return p ? perimeterAt(area, p) : null
}

// 線の端の、道筋の計算に渡す固定の位置（ふち一周の割合。null は自由）: 接点パート part があればその端、
// 決まった点を持つ形ならその点、ほかは書いた位置 at のまま
export function endAtOf(area: PortArea, part: string | undefined, at: number | null, other: Rect): number | null {
  const onPart = part !== undefined ? partPoint(area, part, other) : null
  if (onPart) return perimeterAt(area, onPart)
  if (area.points && area.points.length > 0) return perimeterAt(area, portPoint(area, area.points, at, other))
  return at
}

// 自分に戻る線の、接点パートを指す輪を形の外へ出す幅（2 本目からはこれずつ外へ）
const PART_LOOP_DEPTH = 24

// 接点パートを指す、自分に戻る線（同じテーブルの列を指す外部キーなど）: 形の右の辺から出て、外を回って右の辺へ戻る括弧の形。
// 接点パートを書いていない端は、形の右の辺の真ん中の高さ（決まった点を持つ形は、その右の辺の点）。index はその形の何本目の、接点パートを指す輪か。
// どちらの端も接点パートを指していなければ null（ふつうの自分に戻る線）
export function partLoop(
  area: PortArea,
  exitPart: string | undefined,
  enterPart: string | undefined,
  index: number,
): { points: Point[]; ends: { exit: Point[]; enter: Point[] } } | null {
  if (exitPart === undefined && enterPart === undefined) return null
  const right = area.x + area.w
  const away: Rect = { x: right + 1, y: area.y, w: 1, h: area.h }
  const plain = (): Point => {
    const onSide = area.points?.filter(p => p.x === right)
    return onSide && onSide.length > 0 ? (onSide[0] as Point) : { x: right, y: area.y + area.h / 2 }
  }
  const endOf = (part: string | undefined): Point =>
    (part !== undefined ? partPoint(area, part, away) : null) ?? plain()
  const p = endOf(exitPart)
  const q = endOf(enterPart)
  const x = right + PART_LOOP_DEPTH * (index + 1)
  return { points: [p, { x, y: p.y }, { x, y: q.y }, q], ends: { exit: [p], enter: [q] } }
}

// 形 id の上の点 p（紙の座標）にある接点パートの id（形の左右の幅に、左右へ margin を足した中で、帯の高さに入る物）。無ければ undefined。
// 端のつまみは形の縁に乗るので、つまみを動かすときは少し外へずれても同じ形の行のままにする（margin）
export function dropPart(areas: ReadonlyMap<string, PortArea>, id: string, p: Point, margin = 0): string | undefined {
  const a = areas.get(id)
  if (!a?.parts || p.x < a.x - margin || p.x > a.x + a.w + margin) return undefined
  return a.parts.find(x => p.y >= x.y && p.y < x.y + x.h)?.id
}

// 端 end（始点 exit か終点 enter）の接点パートの項目の名前
export const partKey = (end: "exit" | "enter") => (end === "exit" ? "exitPart" : "enterPart")
