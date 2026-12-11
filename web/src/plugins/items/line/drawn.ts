// ページの線を描く形にする純粋な関数: 形の四角から、線ごとの点の並び・見える線（端の形の付け根で止めた点の並び）・端の形・キャプションの札の枠を決める。
// 2 つの形を結ぶ線は道筋の計算（route.ts。ほかの形は、道筋に関わりうるものだけを避ける）、自分に戻る線は形の角の輪（selfloop.ts）。
// 自分に戻る線は、ほかの線を描いたあとに、ほかの形とほかの線を避ける角に描く（同じ形の 2 本目からは、同じ角で輪を大きくする）
import type { ConnectorData, Point } from "../../../plugin-api"
import { type DrawnPath, endOwners, type PortArea } from "../../base"
import { captionBox, captionLabel } from "./caption"
import { type Head, headDraw } from "./heads"
import { areaOn, BEND_MARGIN, type EndOn, endOnProps, lineEndAreaOf, type PlacedLine } from "./placed"
import { fewestRoute, type Route, route, sideAt } from "./route"
import { scopeObstacles } from "./route-avoid"
import { alignedEnds, isAligned, perimeterAt, vertexAt } from "./route-ends"
import type { EndMemory, RouteInput, RouteShape, Segment } from "./route-shape"
import { selfLoop } from "./selfloop"
import { keepApart, type Routed, separateEnds, splitVertices } from "./spread"

export interface DrawnLine {
  id: string
  points: Point[] // 線の点の並び（始点から終点。当たりはこの上で取る）
  shown: Point[] // 見える線（端の形の付け根で止める）
  heads: { fill: string; stroke: string } // 端の形（塗る形と線で描く形の path）
  dashed: boolean
  caption: { text: string; box: { x: number; y: number; w: number; h: number } } | null
  shape: RouteShape | null // 折れ線の形（直線・自分に戻る線は null）
  segments: Segment[] // ドラッグで動かせる途中の区間
  ends: { exit: Point[]; enter: Point[] } // 両端をつまんで動かせる道（形のふち。自分に戻る線は、もう一方の端の辺とその両隣）
  memory: EndMemory | null // 自由な端を描いた辺と位置（折れ線だけ。次に描くときに渡すと、その辺に留まる）
  on: EndOns // 両端を描いた所（絵を持つ形の端だけ。自動の端も、描いた方）
}

// 線の両端がつながる所（絵を持たない形の端は無し）
interface EndOns {
  exit: EndOn | undefined
  enter: EndOn | undefined
}

// 道筋の、描く形のほかの所
type Geometry = Pick<DrawnLine, "points" | "shape" | "segments" | "ends" | "memory" | "on">

// 留まった形が一番よい形よりこれだけ以上折れ目が多ければ、留まるのをやめる（手を離したとき。2 だと、相手の端を動かさずに Z 字で結んだ形まで、離した瞬間にまっすぐへ戻ってしまう）
const LOOSEN_BENDS = 3

// 描き方の指定。memory は線ごとの、自由な端が前に描いた辺と位置（渡した線はその辺に留まる。折れ目 STICKY_BENDS まで）。
// loose の線は、留まった形が一番よい形より LOOSEN_BENDS 以上折れ目が多ければ、留まらずに一番よい形で描く。
// cache は線ごとの道筋の覚え（入力が同じなら計算し直さない。描く側が持ち、同じものを渡し続ける）
export interface DrawOptions {
  memory?: ReadonlyMap<string, EndMemory>
  loose?: ReadonlySet<string>
  cache?: LineCache
}

// 線ごとの道筋の覚え（描く側が持つ）。rects は前に描いた形のつながる範囲（JSON）。それが同じなら、線の項目が同じ線は道筋の入力も作り直さない
export interface LineCache {
  rects: string
  lines: Map<string, { line: string; key: string; input: RouteInput; route: Route }>
}
export const newLineCache = (): LineCache => ({ rects: "", lines: new Map() })

// p から q へ向かって d だけ進んだ点
function toward(p: Point, q: Point, d: number): Point {
  const len = Math.hypot(q.x - p.x, q.y - p.y)
  if (!len) return p
  return { x: p.x + ((q.x - p.x) / len) * d, y: p.y + ((q.y - p.y) / len) * d }
}

// 点の並びと端の形から、見える線と端の形の path
function painted(points: Point[], start: Head | undefined, end: Head | undefined) {
  const n = points.length
  const shown = points.map(p => ({ ...p }))
  const ds = start && n >= 2 ? headDraw(start, points[1] as Point, points[0] as Point) : null
  const de = end && n >= 2 ? headDraw(end, points[n - 2] as Point, points[n - 1] as Point) : null
  if (ds?.trim) shown[0] = toward(points[0] as Point, points[1] as Point, ds.trim)
  if (de?.trim) shown[n - 1] = toward(points[n - 1] as Point, points[n - 2] as Point, de.trim)
  return {
    shown,
    heads: { fill: (ds?.fill ?? "") + (de?.fill ?? ""), stroke: (ds?.stroke ?? "") + (de?.stroke ?? "") },
  }
}

// 2 つの形を結ぶ線の道筋を決める入力（ほかの形は、道筋に関わりうるものだけ）。rects は形のつながる範囲（辺の真ん中だけにつなぐ形は、端を頂点に限る）。
// 両端の形の四角が無い線と、自分に戻る線は null
export function routeInputOf(l: PlacedLine, rects: ReadonlyMap<string, PortArea>, elbow: boolean): RouteInput | null {
  return resolvedEnds(l, rects, elbow)?.input ?? null
}

// 線 l の道筋の入力と、両端のつながる所（exitOn・enterOn。絵を持たない形の端は無し）: 書いたつながる所か、書いていなければ絵。
// 自動の端（つながる所も固定の位置も書いていない、絵を持つ形の端）は、絵につないで引いた道筋がその形の下の辺から出入りするなら、全体につなぐ
function resolvedEnds(
  l: PlacedLine,
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
): { input: RouteInput; exitOn: EndOn | undefined; enterOn: EndOn | undefined } | null {
  const a = lineEndAreaOf(rects, l, "from")
  const b = lineEndAreaOf(rects, l, "to")
  if (!a || !b || l.from === l.to) return null
  const onOf = (id: string, on: EndOn | undefined) => (rects.get(id)?.figure ? (on ?? "figure") : undefined)
  const exitOn = onOf(l.from, l.props.exitOn)
  const enterOn = onOf(l.to, l.props.enterOn)
  const input = inputOf(l, rects, elbow, a, b)
  const autoExit = exitOn !== undefined && l.props.exitOn === undefined && l.props.exitAt === undefined
  const autoEnter = enterOn !== undefined && l.props.enterOn === undefined && l.props.enterAt === undefined
  if (!autoExit && !autoEnter) return { input, exitOn, enterOn }
  const pts = fewestRoute(input).points
  const fromBelow = autoExit && sideAt(a, pts[0] as Point) === "b"
  const toBelow = autoEnter && sideAt(b, pts[pts.length - 1] as Point) === "b"
  if (!fromBelow && !toBelow) return { input, exitOn, enterOn }
  const wa = fromBelow ? (areaOn(rects, l.from, "whole") as PortArea) : a
  const wb = toBelow ? (areaOn(rects, l.to, "whole") as PortArea) : b
  return {
    input: inputOf(l, rects, elbow, wa, wb),
    exitOn: fromBelow ? "whole" : exitOn,
    enterOn: toBelow ? "whole" : enterOn,
  }
}

// 線 l を、範囲 a から b へ引く道筋の入力
function inputOf(
  l: PlacedLine,
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
  a: PortArea,
  b: PortArea,
): RouteInput {
  const own = endOwners([l.from, l.to], rects)
  const input = {
    a,
    b,
    elbow: (l.props.route ?? (elbow ? "elbow" : "straight")) === "elbow",
    via: l.props.via ?? null,
    // 両端の形と、その先祖（端の形を中に持つ形。線はその枠を越えて出る）は避けない
    obstacles: [...rects].filter(([id]) => !own.has(id)).map(([, r]) => r),
    margin: BEND_MARGIN,
    exitAt: l.props.exitAt ?? null,
    enterAt: l.props.enterAt ?? null,
    aVertex: a.midpoints ?? false,
    bVertex: b.midpoints ?? false,
  }
  return { ...input, obstacles: scopeObstacles(input) }
}

// 整列: 線 l の今の形のまま、両端をその辺の一番よい位置（向き合う辺どうしでまっすぐ結べるならその位置、そうでなければ辺の真ん中）に置いた端の位置。
// 今の形は、ページの線 lines（l は今の項目に置き換える）を描いた形。もう整列していて手で直した区間も無ければ null（自分に戻る線・描けない線も null）
export function alignedEndsOf(
  l: PlacedLine,
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
  lines: readonly PlacedLine[] = [l],
): { exitAt: number; enterAt: number; exitOn?: EndOn; enterOn?: EndOn } | null {
  const ends = resolvedEnds(l, rects, elbow)
  const pts = drawLines(
    lines.map(x => (x.id === l.id ? l : x)),
    rects,
    elbow,
  ).find(d => d.id === l.id)?.points
  if (!ends || !pts) return null
  // 置いた端の位置は、描いた範囲のふちの割合なので、描いた所も書く
  return isAligned(ends.input, pts)
    ? null
    : { ...alignedEnds(ends.input, pts), ...endOnProps(ends.exitOn, ends.enterOn) }
}

// ページの線を描く形にする。rects は形のつながる範囲（紙の座標。portAreasOf）、elbow はページの既定が折れ線か。両端の形の四角が無い線は描かない
export function drawLines(
  lines: readonly PlacedLine[],
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
  options: DrawOptions = {},
): DrawnLine[] {
  const geos = new Map<string, Geometry>()
  const others = (ids: readonly string[]) => {
    const own = endOwners(ids, rects)
    return [...rects].filter(([id]) => !own.has(id)).map(([, r]) => r)
  }
  // 辺の真ん中だけにつなぐ形から出る線の頂点（spread.ts）
  const split = splitVertices(lines, rects)
  const routed: Routed[] = []
  const cache = options.cache
  const rectsKey = cache ? JSON.stringify([...rects]) : ""
  const sameRects = cache?.rects === rectsKey
  if (cache) cache.rects = rectsKey
  for (const l of lines) {
    const v = split.get(l.id)
    const memory = options.memory?.get(l.id) ?? null
    const loose = options.loose?.has(l.id) ?? false
    const hit = cache?.lines.get(l.id)
    const line = JSON.stringify([l.from, l.to, l.props, elbow, v, memory, loose])
    // 形の範囲も線の項目も前と同じなら、道筋の入力も同じ
    if (sameRects && hit?.line === line) {
      routed.push({ line: l, input: hit.input, route: hit.route })
      continue
    }
    const found = routeInputOf(l, rects, elbow)
    if (!found) {
      cache?.lines.delete(l.id)
      continue
    }
    const base = v && found.exitAt == null ? { ...found, exitAt: perimeterAt(found.a, vertexAt(found.a, v)) } : found
    const key = JSON.stringify([base, memory, loose])
    if (hit?.key === key) {
      cache?.lines.set(l.id, { ...hit, line, input: base })
      routed.push({ line: l, input: base, route: hit.route })
      continue
    }
    // 留まる辺が無ければ、折れ目の一番少ない形
    let r = memory ? route({ ...base, memory }) : fewestRoute(base)
    if (memory && loose) {
      const best = fewestRoute(base)
      if (r.bends - best.bends >= LOOSEN_BENDS) r = best
    }
    cache?.lines.set(l.id, { line, key, input: base, route: r })
    routed.push({ line: l, input: base, route: r })
  }
  // 同じ形の同じ所に入る線を散らす（spread.ts）
  separateEnds(routed)
  // 先の線の端と同じ所にある端を、空いている辺へ回す（spread.ts）
  keepApart(routed)
  for (const { line, input, route: r } of routed) {
    geos.set(line.id, {
      points: r.points,
      shape: r.shape,
      segments: r.segments,
      ends: r.ends,
      memory: r.memory,
      on: { exit: onOfArea(rects, line.from, input.a), enter: onOfArea(rects, line.to, input.b) },
    })
  }
  const loops = new Map<string, number>()
  for (const l of lines) {
    const r = lineEndAreaOf(rects, l, "from")
    if (!r || l.from !== l.to) continue
    const index = loops.get(l.from) ?? 0
    loops.set(l.from, index + 1)
    const at = { exit: l.props.exitAt ?? null, enter: l.props.enterAt ?? null }
    // 避けるのは、同じ形の自分に戻る線を除いたほかの線（同じ形の線は、同じ角で輪を大きくして重ねる）
    const drawn = lines
      .filter(o => o.from !== l.from || o.to !== l.from)
      .flatMap(o => {
        const g = geos.get(o.id)
        return g ? [g.points] : []
      })
    const loop = selfLoop(r, others([l.from]), index, drawn, at)
    const on = onOfArea(rects, l.from, r)
    geos.set(l.id, {
      points: loop.points,
      shape: null,
      segments: [],
      ends: loop.ends,
      memory: null,
      on: { exit: on, enter: on },
    })
  }
  return lines.flatMap(l => {
    const geo = geos.get(l.id)
    if (!geo) return []
    const pts = geo.points
    const text = l.props.caption?.trim() ?? ""
    const box = text ? captionBox(pts, { at: l.props.captionAt, offset: l.props.captionOffset }, l.from === l.to) : null
    return [
      {
        id: l.id,
        points: pts,
        ...painted(pts, l.props.startHead, l.props.endHead),
        dashed: l.props.dash === "dashed",
        caption: box && { text, box },
        shape: geo.shape,
        segments: geo.segments,
        ends: geo.ends,
        memory: geo.memory,
        on: geo.on,
      },
    ]
  })
}

// 形 id の範囲 area が、絵か形の全体か（絵を持たない形は無し）
function onOfArea(rects: ReadonlyMap<string, PortArea>, id: string, area: PortArea): EndOn | undefined {
  const whole = rects.get(id)
  if (!whole?.figure) return undefined
  return area.y === whole.y && area.h === whole.h ? "whole" : "figure"
}

// ページの線を描いたときの外枠（線の点の並びとキャプションの札。紙の座標）。描く線が無ければ null。
// 描くときにだけある状態（前に描いた辺など）は使わない。rects は形のつながる範囲、elbow はページの既定が折れ線か。
// 受け取る線は置いた線のデータ（線の定義の bounds から呼ぶので、型は線の定義に頼らない形で受ける）
export function linesBounds(
  lines: readonly ConnectorData[],
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
): { x: number; y: number; w: number; h: number } | null {
  const pts = drawLines(lines as readonly PlacedLine[], rects, elbow).flatMap(d => {
    const c = d.caption?.box
    return c ? [...d.points, { x: c.x, y: c.y }, { x: c.x + c.w, y: c.y + c.h }] : d.points
  })
  if (pts.length === 0) return null
  const x = Math.min(...pts.map(p => p.x))
  const y = Math.min(...pts.map(p => p.y))
  return { x, y, w: Math.max(...pts.map(p => p.x)) - x, h: Math.max(...pts.map(p => p.y)) - y }
}

// どの印刷区画に属するかを決める線の点: 手で直した区間（via）を持つ線の折れ目（描いた点から両端を除いた物）。引数は linesBounds と同じ
export function linesBelongingPoints(
  lines: readonly ConnectorData[],
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
): Point[] {
  const handled = (lines as readonly PlacedLine[]).filter(l => l.props.via)
  return drawLines(handled, rects, elbow).flatMap(d => d.points.slice(1, -1))
}

// ページの線を描いた通り道（base の drawnPathsOf）: 線ごとの点の並びと、キャプションの札そのものの四角（caption.ts の captionLabel）。引数は linesBounds と同じ
export function linesDrawnPaths(
  lines: readonly ConnectorData[],
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
): DrawnPath[] {
  return drawLines(lines as readonly PlacedLine[], rects, elbow).map(d => ({
    id: d.id,
    points: d.points,
    parts: d.caption ? [{ part: "caption", rect: captionLabel(d.caption.text, d.caption.box) }] : [],
  }))
}
