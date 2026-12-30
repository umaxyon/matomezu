// ページの線を描く形にする純粋な関数: 形の四角から、線ごとの点の並び・見える線（端の形の付け根で止めた点の並び）・端の形・キャプションの札の枠を決める。
// 2 つの形を結ぶ線は道筋の計算（route.ts。ほかの形は、道筋に関わりうるものだけを避ける）、自分に戻る線は形の角の輪（selfloop.ts）。
// 自分に戻る線は、ほかの線を描いたあとに、ほかの形とほかの線を避ける角に描く（同じ形の 2 本目からは、同じ角で輪を大きくする）
import type { ConnectorData, Point } from "../../../plugin-api"
import { type DrawnPath, endOwners, type PortArea, vertexAt } from "../../base"
import { captionBox, captionLabel, captionLines } from "./caption"
import { type Head, headDraw } from "./heads"
import { endAtOf, type LineRouteInput, partLoop } from "./part-ends"
import { areaOn, BEND_MARGIN, type EndOn, endOnProps, holdsFigure, lineEndAreaOf, type PlacedLine } from "./placed"
import { fewestRoute, type Route, route, sideAt } from "./route"
import { scopeObstacles } from "./route-avoid"
import { alignedEnds, endSide, isAligned, perimeterAt, sideOf } from "./route-ends"
import type { EndMemory, RouteShape, Segment } from "./route-shape"
import { selfLoop } from "./selfloop"
import { keepApart, type Routed, separateEnds, splitVertices, type UntangleMemo, untangleLines } from "./spread"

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
  on: EndOns // 両端を描いた所（ピクトを持つ形の端だけ。自動の端も、描いた方）
}

// 線の両端がつながる所（ピクトを持たない形の端は無し）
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
  lines: Map<string, { line: string; key: string; input: LineRouteInput; route: Route; on: EndOns }>
  untangled?: UntangleMemo // もつれを減らす直し（spread.ts の untangleLines）の、線ごとの覚え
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
export function routeInputOf(
  l: PlacedLine,
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
): LineRouteInput | null {
  return resolvedEnds(l, rects, elbow)?.input ?? null
}

// 線 l の道筋の入力と、両端のつながる所（ピクトを持たない形の端は無し）: 書いたつながる所か、書いていなければピクト。
// 自動の端（つながる所も固定の位置も書いていない、ピクトを持つ形の端）は、ピクトにつないで routeOf で引いた道筋がその形の下の辺から出入りするなら、全体につなぐ。
// routeOf は描くときと同じ引き方を渡す（前に描いた辺に留まるなど）。引いた道筋をそのまま使えるなら route に返す（全体につなぎ直したら null）
function resolvedEnds(
  l: PlacedLine,
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
  routeOf: (input: LineRouteInput) => Route = fewestRoute,
): { input: LineRouteInput; route: Route | null; on: EndOns } | null {
  const a = lineEndAreaOf(rects, l, "from")
  const b = lineEndAreaOf(rects, l, "to")
  if (!a || !b || l.from === l.to) return null
  const exit = writtenOn(rects, l.from, l.props.exitOn)
  const enter = writtenOn(rects, l.to, l.props.enterOn)
  const input = inputOf(l, rects, elbow, a, b)
  const autoExit = exit !== undefined && l.props.exitOn === undefined && l.props.exitAt === undefined
  const autoEnter = enter !== undefined && l.props.enterOn === undefined && l.props.enterAt === undefined
  if (!autoExit && !autoEnter) return { input, route: null, on: { exit, enter } }
  const route = routeOf(input)
  const pts = route.points
  const fromBelow = autoExit && sideAt(a, pts[0] as Point) === "b"
  const toBelow = autoEnter && sideAt(b, pts[pts.length - 1] as Point) === "b"
  if (!fromBelow && !toBelow) return { input, route, on: { exit, enter } }
  const wa = fromBelow ? (areaOn(rects, l.from, "whole") as PortArea) : a
  const wb = toBelow ? (areaOn(rects, l.to, "whole") as PortArea) : b
  return {
    input: inputOf(l, rects, elbow, wa, wb),
    route: null,
    on: { exit: fromBelow ? "whole" : exit, enter: toBelow ? "whole" : enter },
  }
}

// 形 id の端に書いたつながる所 on（書いていなければピクト）。ピクトを持たない形は無し
const writtenOn = (rects: ReadonlyMap<string, PortArea>, id: string, on: EndOn | undefined): EndOn | undefined =>
  holdsFigure(rects, id) ? (on ?? "figure") : undefined

// 線 l を、範囲 a から b へ引く道筋の入力
function inputOf(
  l: PlacedLine,
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
  a: PortArea,
  b: PortArea,
): LineRouteInput {
  const own = endOwners([l.from, l.to], rects)
  const input = {
    a,
    b,
    elbow: (l.props.route ?? (elbow ? "elbow" : "straight")) === "elbow",
    via: l.props.via ?? null,
    // 両端の形と、その先祖（端の形を中に持つ形。線はその枠を越えて出る）は避けない。先祖の文字の在る所（見出しなど）は避ける
    obstacles: [
      ...[...rects].filter(([id]) => !own.has(id)).map(([, r]) => r),
      ...[...own].filter(id => id !== l.from && id !== l.to).flatMap(id => rects.get(id)?.textRects ?? []),
    ],
    margin: BEND_MARGIN,
    // 接点パートにつなぐ端と、決まった点を持つ形の端は、その点に固定して引く（part-ends.ts）
    exitAt: endAtOf(a, l.props.exitPart, l.props.exitAt ?? null, b),
    enterAt: endAtOf(b, l.props.enterPart, l.props.enterAt ?? null, a),
    aVertex: a.midpoints ?? false,
    bVertex: b.midpoints ?? false,
  }
  return { ...input, obstacles: scopeObstacles(input) }
}

// 整列: 線 l の今の形のまま、両端をその辺の一番よい位置（向き合う辺どうしでまっすぐ結べるならその位置、そうでなければ辺の真ん中）に置いた端の位置。
// 今の形は、ページの線 lines（l は今の項目に置き換える）を描いた形。もう整列していて手で直した区間も無ければ null（自分に戻る線・描けない線も null）。
// 接点パートにつないだ端は接点パートで決まるので、位置もつながる所も返さない
export function alignedEndsOf(
  l: PlacedLine,
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
  lines: readonly PlacedLine[] = [l],
): { exitAt?: number; enterAt?: number; exitOn?: EndOn; enterOn?: EndOn } | null {
  const drawn = drawLines(
    lines.map(x => (x.id === l.id ? l : x)),
    rects,
    elbow,
  ).find(d => d.id === l.id)
  if (!drawn) return null
  // 描いた所（ピクトか全体）で道筋の入力を作り、置いた端の位置はそのふちの割合なので、描いた所も書く
  const on = endOnProps(drawn.on.exit, drawn.on.enter)
  const ends = resolvedEnds({ ...l, props: { ...l.props, ...on } }, rects, elbow)
  if (!ends) return null
  const held = { exit: l.props.exitPart !== undefined, enter: l.props.enterPart !== undefined }
  const pts = drawn.points
  const stuck = {
    exit: stuckPoint(ends.input.a, held.exit, pts, false),
    enter: stuckPoint(ends.input.b, held.enter, pts, true),
  }
  if (isAligned(ends.input, pts, stuck)) return null
  const { exitAt, enterAt } = alignedEnds(ends.input, pts, stuck)
  return {
    ...(held.exit ? {} : { exitAt, ...endOnProps(drawn.on.exit, undefined) }),
    ...(held.enter ? {} : { enterAt, ...endOnProps(undefined, drawn.on.enter) }),
  }
}

// 整列しても辺の上を動かせない端の点: 接点パートにつないだ端（held）は今の点、決まった点を持つ形の端は今の辺の決まった点。動かせる端は undefined
function stuckPoint(area: PortArea, held: boolean, pts: Point[], last: boolean): Point | undefined {
  const now = pts[last ? pts.length - 1 : 0]
  if (held) return now
  if (!area.points || area.points.length === 0) return undefined
  const side = endSide(area, pts, last)
  return area.points.find(p => sideOf(area, p) === side) ?? now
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
  const ons = new Map<string, EndOns>() // 線ごとの、両端を描いた所（resolvedEnds）
  const cache = options.cache
  const rectsKey = cache ? JSON.stringify([...rects]) : ""
  const sameRects = cache?.rects === rectsKey
  if (cache) {
    // 途中で止められたら（アクションの時間切れ）、覚えには前の範囲の線と今の範囲の線が混ざる。どの範囲とも合わない値にしておき、線を全部見てから書く
    cache.rects = ""
    // 覚えは前に描いたときの形の範囲で作ったので、この呼び出しで描かない線の覚えは捨てる（消して戻した線や、別のページの同じ id の線に使わない）
    const drawing = new Set(lines.map(l => l.id))
    for (const id of cache.lines.keys()) if (!drawing.has(id)) cache.lines.delete(id)
    for (const id of cache.untangled?.keys() ?? []) if (!drawing.has(id)) cache.untangled?.delete(id)
  }
  for (const l of lines) {
    const v = split.get(l.id)
    const memory = options.memory?.get(l.id) ?? null
    const loose = options.loose?.has(l.id) ?? false
    const hit = cache?.lines.get(l.id)
    const line = JSON.stringify([l.from, l.to, l.props, elbow, v, memory, loose])
    // 形の範囲も線の項目も前と同じなら、道筋の入力も同じ
    if (sameRects && hit?.line === line) {
      routed.push({ line: l, input: hit.input, route: hit.route })
      ons.set(l.id, hit.on)
      continue
    }
    // 辺の真ん中だけにつなぐ形から出る線は、始点を分けた頂点に置く
    const withVertex = (input: LineRouteInput): LineRouteInput =>
      v && input.exitAt == null ? { ...input, exitAt: perimeterAt(input.a, vertexAt(input.a, v)) } : input
    // 留まる辺が無ければ、折れ目の一番少ない形
    const drawRoute = (base: LineRouteInput): Route => {
      const r = memory ? route({ ...base, memory }) : fewestRoute(base)
      if (!memory || !loose) return r
      const best = fewestRoute(base)
      return r.bends - best.bends >= LOOSEN_BENDS ? best : r
    }
    // 自動の端をピクトか全体か決めるのも、描くのと同じ引き方で
    const found = resolvedEnds(l, rects, elbow, input => drawRoute(withVertex(input)))
    if (!found) {
      cache?.lines.delete(l.id)
      continue
    }
    const base = withVertex(found.input)
    ons.set(l.id, found.on)
    const key = JSON.stringify([base, memory, loose])
    if (hit?.key === key) {
      cache?.lines.set(l.id, { ...hit, line, input: base, on: found.on })
      routed.push({ line: l, input: base, route: hit.route })
      continue
    }
    const r = found.route ?? drawRoute(base)
    cache?.lines.set(l.id, { line, key, input: base, route: r, on: found.on })
    routed.push({ line: l, input: base, route: r })
  }
  if (cache) cache.rects = rectsKey
  // 同じ形の同じ所に入る線を散らす（spread.ts）
  separateEnds(routed)
  // 先の線の端と同じ所にある端を、空いている辺へ回す（spread.ts）
  keepApart(routed)
  // ほかの線と交わるか同じ所を走る線を、もつれの少ない形にする（spread.ts。線ごとの覚えは cache に）
  if (cache && !cache.untangled) cache.untangled = new Map()
  untangleLines(routed, id => rects.get(id)?.textRects ?? [], cache?.untangled)
  for (const { line, route: r } of routed) {
    geos.set(line.id, {
      points: r.points,
      shape: r.shape,
      segments: r.segments,
      ends: r.ends,
      memory: r.memory,
      on: ons.get(line.id) ?? { exit: undefined, enter: undefined },
    })
  }
  const loops = new Map<string, number>()
  const partLoops = new Map<string, number>()
  for (const l of lines) {
    const r = lineEndAreaOf(rects, l, "from")
    if (!r || l.from !== l.to) continue
    // 接点パートを指す輪は、形の右の外を回る括弧の形（part-ends.ts）
    const partIndex = partLoops.get(l.from) ?? 0
    const onParts = partLoop(r, l.props.exitPart, l.props.enterPart, partIndex)
    if (onParts) {
      partLoops.set(l.from, partIndex + 1)
      geos.set(l.id, { ...onParts, shape: null, segments: [], memory: null, on: { exit: undefined, enter: undefined } })
      continue
    }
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
    // 自分に戻る線は、両端とも始点に書いた方（line-connect・line-update が両端の違う線を断る）
    const on = writtenOn(rects, l.from, l.props.exitOn)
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

// AI のアクションのたびに、外枠と、重なりと切れた文字の知らせとが、ページの線を全部描き直すので、画面の線（LineView）と同じ覚えを持ち回す。
// 覚えは入力が同じ線にだけ使い、描かない線の覚えは捨てるので、描く形は覚えなしと同じ
const pathsCache = newLineCache()

// ページごとの描いた線の覚え（入力の JSON → 描いた線）。1 つのアクションの中で、同じ並べ方のページの外枠と通り道を続けて求めるので、
// 端を散らす・もつれを減らす計算を繰り返さない。返した線は書き換えない。古い物から捨てる
const DRAWN_KEPT = 8
const drawnKept = new Map<string, readonly DrawnLine[]>()

// 描くときにだけある状態を使わずに描いた、ページの線
function drawnLinesOf(
  lines: readonly PlacedLine[],
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
): readonly DrawnLine[] {
  if (lines.length === 0) return []
  const key = JSON.stringify([elbow, lines, [...rects]])
  const kept = drawnKept.get(key)
  if (kept) return kept
  const made = drawLines(lines, rects, elbow, { cache: pathsCache })
  drawnKept.set(key, made)
  if (drawnKept.size > DRAWN_KEPT) drawnKept.delete(drawnKept.keys().next().value as string)
  return made
}

// ページの線を描いたときの外枠（線の点の並びとキャプションの札。紙の座標）。描く線が無ければ null。
// 描くときにだけある状態（前に描いた辺など）は使わない。rects は形のつながる範囲、elbow はページの既定が折れ線か。
// 受け取る線は置いた線のデータ（線の定義の bounds から呼ぶので、型は線の定義に頼らない形で受ける）
export function linesBounds(
  lines: readonly ConnectorData[],
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
): { x: number; y: number; w: number; h: number } | null {
  const pts = drawnLinesOf(lines as readonly PlacedLine[], rects, elbow).flatMap(d => {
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

// ページの線を描いた通り道（base の drawnPathsOf）: 線ごとの点の並びと、キャプションの札そのものの四角（caption.ts の captionLabel）と、その行。引数は linesBounds と同じ
export function linesDrawnPaths(
  lines: readonly ConnectorData[],
  rects: ReadonlyMap<string, PortArea>,
  elbow: boolean,
): DrawnPath[] {
  return drawnLinesOf(lines as readonly PlacedLine[], rects, elbow).map(d => ({
    id: d.id,
    points: d.points,
    parts: d.caption ? [{ part: "caption", rect: captionLabel(d.caption.text, d.caption.box) }] : [],
    shownLines: d.caption ? [{ part: "caption", lines: captionLines(d.caption.text, d.caption.box) }] : [],
  }))
}
