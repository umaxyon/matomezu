// 線の端を散らす決まり（純粋な関数）: 1 つの形の同じ所に、線の端を重ねない。
// - 辺の真ん中だけにつなぐ形（ひし形など）から出る線は、1 つの頂点から 2 本出さない（splitVertices）
// - 同じ形の同じ所に入る線が 2 本以上あれば、1 本だけ残し、ほかは空いている辺へ逃がす（separateEnds）
// - 線の始点か終点が、ほかの線の端（出る端と入る端）と同じ所にあれば、後の線を空いている辺へ回す。始点は反時計回り、終点は時計回りの順に
//   候補を並べ、ほかの線と交わらない・折れ目の少ない組み合わせを選ぶ（keepApart）
// - ほかの線と交わるか同じ所を走る線は、それの少ない形があれば、折れ目を UNTANGLE_EXTRA_BENDS 本まで増やしてその形にする（untangleLines）
// どれも描くときだけ決め、データは書き換えない。固定した端と、接点パートにつないだ端は動かさない。
// 決まった点を持つ形（クラスの箱など）の端は、空いている辺の決まった点へだけ動かす
import type { Point } from "../../../plugin-api"
import { type PortArea, passes, pathTangle, type Side } from "../../base"
import { centerOf, type Rect } from "./geom"
import { holdsPart, type LineRouteInput, spotOn } from "./part-ends"
import { areaOn, type PlacedLine } from "./placed"
import { type CheaperBy, cheaperRoute, fewestRoute, type Route, routeOnSides, sideAt } from "./route"
import type { SegmentCost } from "./route-avoid"
import { type Axis, LOOP_DEPTH } from "./route-shape"

const VERTEX_DIR: Record<Side, Point> = { t: { x: 0, y: -1 }, r: { x: 1, y: 0 }, b: { x: 0, y: 1 }, l: { x: -1, y: 0 } }
// 頂点を割り当てる線の数の上限（頂点は 4 つ）
const MAX_SPLIT = 4
// 同じ所とみなす、端どうしの距離（割合を丸めたずれ）
const SAME_END = 6

// 中心から (dx, dy) の向きに一番近い頂点
const facingVertex = ({ x, y }: Point): Side => (Math.abs(x) > Math.abs(y) ? (x > 0 ? "r" : "l") : y > 0 ? "b" : "t")

// 頂点 v の向きと、相手への向き d のなす角
function misfit(v: Side, d: Point): number {
  const u = VERTEX_DIR[v]
  const len = Math.hypot(d.x, d.y) || 1
  return Math.acos(Math.max(-1, Math.min(1, (u.x * d.x + u.y * d.y) / len)))
}

// 線ごとの相手への向き targets に、別々の頂点を割り当てる。avoid の頂点（入ってくる線が使う頂点）は、空いていれば使わない。
// 頂点の向きと相手の向きのなす角の合計が一番小さい割り当て。MAX_SPLIT 本より多ければ割り当てない（null）
export function assignVertices(targets: readonly Point[], avoid: readonly Side[] = []): (Side | null)[] {
  if (targets.length > MAX_SPLIT) return targets.map(() => null)
  const all: Side[] = ["b", "r", "l", "t"]
  const free = all.filter(v => !avoid.includes(v))
  const pool = free.length >= targets.length ? free : all
  let best: Side[] = []
  let bestCost = Infinity
  const pick = (i: number, used: Side[], cost: number) => {
    if (cost >= bestCost - 1e-9) return
    if (i === targets.length) {
      best = used
      bestCost = cost
      return
    }
    for (const v of pool) if (!used.includes(v)) pick(i + 1, [...used, v], cost + misfit(v, targets[i] as Point))
  }
  pick(0, [], 0)
  return best
}

// 辺の真ん中だけにつなぐ形から出る線の頂点（線の id → 頂点）。始点を固定していない線が 2 本以上ある形だけ。
// 入ってくる線の頂点（入ってくる線の相手に向いた頂点）は、空いていれば避ける
export function splitVertices(lines: readonly PlacedLine[], rects: ReadonlyMap<string, PortArea>): Map<string, Side> {
  const out = new Map<string, Side>()
  // ピクトを持つ形はピクト（頂点に分けるのは、つながる所を書いていない自動の端）
  const center = (id: string) => centerOf(areaOn(rects, id, undefined) as PortArea)
  for (const id of rects.keys()) {
    const r = areaOn(rects, id, undefined) as PortArea
    if (!r.midpoints) continue
    const leaving = lines.filter(l => l.from === id && l.to !== id && l.props.exitAt === undefined && rects.has(l.to))
    if (leaving.length < 2) continue
    const c = centerOf(r)
    const toward = (other: string): Point => {
      const o = center(other)
      return { x: o.x - c.x, y: o.y - c.y }
    }
    const avoid = lines
      .filter(l => l.to === id && l.from !== id && rects.has(l.from))
      .map(l => facingVertex(toward(l.from)))
    const vs = assignVertices(
      leaving.map(l => toward(l.to)),
      avoid,
    )
    leaving.forEach((l, i) => {
      const v = vs[i]
      if (v) out.set(l.id, v)
    })
  }
  return out
}

export interface Routed {
  line: PlacedLine
  input: LineRouteInput
  route: Route
}

// 折れ線の長さ
const lengthOf = (r: Route) =>
  r.points
    .slice(1)
    .reduce((s, q, i) => s + Math.abs(q.x - (r.points[i] as Point).x) + Math.abs(q.y - (r.points[i] as Point).y), 0)

// 線 x の終点を、決まった点を持つ形の、辺 sides の決まった点のどれかに置く形のうち、折れ目の一番少ない形（同じなら短い形）と、その入力。
// 折れ線でない・ほかの箱を避けて引ける点が無ければ null
function enterAtSpots(x: Routed, sides: readonly Side[]): Pick<Routed, "input" | "route"> | null {
  if (!x.input.elbow) return null
  let best: Pick<Routed, "input" | "route"> | null = null
  for (const side of sides) {
    const enterAt = spotOn(x.input.b, side)
    if (enterAt === null) continue
    const input = { ...x.input, enterAt }
    const route = fewestRoute(input)
    if (route.through) continue
    if (
      !best ||
      route.bends < best.route.bends ||
      (route.bends === best.route.bends && lengthOf(route) < lengthOf(best.route) - 0.5)
    )
      best = { input, route }
  }
  return best
}

// 同じ形の同じ所に入る線を散らす: 終点を固定も接点パートへのつなぎもしていない線のうち、同じ形の同じ辺の、端どうしが SAME_END より近いものを 1 組にし、
// 折れ目の少ない線（同じなら短い線）がその所を取る。ほかの線は、その形のまだ線のつながっていない辺のうち、相手に背を向けていない辺から入る
// 折れ目の一番少ない形にする（routeOnSides。決まった点を持つ形は enterAtSpots）。引けなければそのまま重ねる。routed の route を置き換える
export function separateEnds(routed: Routed[]): void {
  const endOf = (x: Routed) => x.route.points[x.route.points.length - 1] as Point
  const groups: Routed[][] = []
  for (const x of routed) {
    if (x.line.props.enterAt !== undefined || holdsPart(x.input.b, x.line.props.enterPart)) continue
    if (x.route.arrangement === "overlap") continue
    const side = sideAt(x.input.b, endOf(x))
    if (!side) continue
    const g = groups.find(
      g =>
        g[0]?.line.to === x.line.to &&
        sideAt(g[0].input.b, endOf(g[0])) === side &&
        Math.hypot(endOf(g[0]).x - endOf(x).x, endOf(g[0]).y - endOf(x).y) < SAME_END,
    )
    if (g) g.push(x)
    else groups.push([x])
  }
  for (const group of groups) {
    if (group.length < 2) continue
    group.sort((x, y) => x.route.bends - y.route.bends || lengthOf(x.route) - lengthOf(y.route))
    const box = (group[0] as Routed).line.to
    const rim = (group[0] as Routed).input.b
    // この形の、もう線がつながっている辺
    const used = new Set<Side | null>(
      routed.flatMap(({ line, route }) => [
        ...(line.to === box ? [sideAt(rim, route.points[route.points.length - 1] as Point)] : []),
        ...(line.from === box ? [sideAt(rim, route.points[0] as Point)] : []),
      ]),
    )
    for (const x of group.slice(1)) {
      // 相手に背を向けていない辺（相手が右上なら上と右。真上なら上と左右）
      const o = centerOf(x.input.a)
      const c = centerOf(rim)
      const dx = o.x - c.x
      const dy = o.y - c.y
      const facing = (["t", "r", "b", "l"] as Side[]).filter(
        s => (s === "t" ? -dy : s === "b" ? dy : s === "l" ? -dx : dx) >= -0.5 && !used.has(s),
      )
      if (rim.points?.length) {
        const placed = enterAtSpots(x, facing)
        if (!placed) continue
        x.input = placed.input
        x.route = placed.route
      } else {
        const better = facing.length ? routeOnSides(x.input, "enter", facing) : null
        if (!better) continue
        x.route = better
      }
      used.add(sideAt(rim, x.route.points[x.route.points.length - 1] as Point))
    }
  }
}

// 辺を時計回りに並べた順
const CLOCKWISE: readonly Side[] = ["t", "r", "b", "l"]

// side から回る向き（1 は時計回り、-1 は反時計回り）にたどった、ほかの 3 つの辺
const turning = (side: Side, dir: 1 | -1): Side[] =>
  [1, 2, 3].map(k => CLOCKWISE[(CLOCKWISE.indexOf(side) + dir * k + 4) % 4] as Side)

// 点の並び pts が、ほかの線 others と交わる所の数（base の pathTangle。並べ方の点数と同じ数え方）。
// 端を回す候補ごとにページの全部の線と比べるので、外枠の重ならない線は数えない（交わらない）
function crossings(pts: Point[], others: Point[][]): number {
  const b = boundsOf(pts)
  let n = 0
  for (const o of others) if (!boundsApart(b, boundsOf(o))) n += pathTangle(pts, o).crossings
  return n
}

// 線の始点か終点が、先の線の端（出る端と入る端）と同じ所にあれば、その端を、形のどの線の端もつながっていない辺の真ん中
// （決まった点を持つ形は、その辺の決まった点）へ回す。
// 候補の辺は、始点は今の辺から反時計回り、終点は時計回りの順に並べ、組み合わせのうち、ほかの線と交わる数が少ない形、
// 同じなら折れ目の少ない形、それも同じなら並べた順の先の形にする（素直につなぐ）。空いている辺が無ければ重ねたまま。
// 入る端どうしの重なりは separateEnds が見るので、出る端が関わる重なりだけ。端を固定した側と、接点パートにつないだ側は動かさない。
// routed の route を置き換える（決まった点へ回した端は input にも書き、もつれを減らすとき（untangleLines）もその点のままにする）
export function keepApart(routed: Routed[]): void {
  const ends = (x: Routed) => ({
    exit: x.route.points[0] as Point,
    enter: x.route.points[x.route.points.length - 1] as Point,
  })
  const near = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y) < SAME_END
  // 形 box の、線 skip のほかの線の端がつながっている辺
  const usedSides = (box: string, rim: PortArea, skip: Routed) =>
    new Set(
      routed.flatMap(y => {
        if (y === skip || y.route.arrangement === "overlap") return []
        const e = ends(y)
        return [
          ...(y.line.from === box ? [sideAt(rim, e.exit)] : []),
          ...(y.line.to === box ? [sideAt(rim, e.enter)] : []),
        ]
      }),
    )
  routed.forEach((x, i) => {
    if (x.route.arrangement === "overlap") return
    const before = routed.slice(0, i).filter(y => y.route.arrangement !== "overlap")
    const e = ends(x)
    // この形のこの点に、先の線の端があるか（入る端どうしは除く）
    const clash = (box: string, p: Point, entering: boolean) =>
      before.some(y => {
        const f = ends(y)
        return (y.line.from === box && near(f.exit, p)) || (!entering && y.line.to === box && near(f.enter, p))
      })
    // 回す先の候補（ふち一周の割合）。空いている辺が無ければ null
    const choices = (box: string, rim: PortArea, p: Point, dir: 1 | -1): number[] | null => {
      const side = sideAt(rim, p)
      if (!side) return null
      const used = usedSides(box, rim, x)
      const free = turning(side, dir).filter(s => !used.has(s))
      const spots = free.flatMap(s => spotOn(rim, s) ?? [])
      return spots.length ? spots : null
    }
    const { exitAt, enterAt, exitPart, enterPart } = x.line.props
    const exits =
      exitAt === undefined && !holdsPart(x.input.a, exitPart) && clash(x.line.from, e.exit, false)
        ? choices(x.line.from, x.input.a, e.exit, -1)
        : null
    const enters =
      enterAt === undefined && !holdsPart(x.input.b, enterPart) && clash(x.line.to, e.enter, true)
        ? choices(x.line.to, x.input.b, e.enter, 1)
        : null
    if (exits === null && enters === null) return
    const others = routed.filter(y => y !== x).map(y => y.route.points)
    let best: { input: LineRouteInput; route: Route; cross: number } | null = null
    for (const ex of exits ?? [x.input.exitAt ?? null])
      for (const en of enters ?? [x.input.enterAt ?? null]) {
        const input = { ...x.input, exitAt: ex, enterAt: en }
        const route = fewestRoute(input)
        const cross = crossings(route.points, others)
        if (!best || cross < best.cross || (cross === best.cross && route.bends < best.route.bends))
          best = { input, route, cross }
      }
    if (!best) return
    if (exits && x.input.a.points?.length) x.input = { ...x.input, exitAt: best.input.exitAt }
    if (enters && x.input.b.points?.length) x.input = { ...x.input, enterAt: best.input.enterAt }
    x.route = best.route
  })
}

// もつれを減らすために増やしてよい折れ目の数
const UNTANGLE_EXTRA_BENDS = 2
// 1 ページで形を選び直す線の数の上限（候補を挙げるのが重いため）。もつれの多い線から選び直す
const UNTANGLE_MAX = 16

interface Bounds {
  x0: number
  y0: number
  x1: number
  y1: number
  rect: Rect // 同じ範囲を四角で（pathTangle に渡す）
}

// 点の並び pts を囲む四角。線の形の点の並びは書き換えないので、線どうしを組ごとに比べるたびに測り直さないよう、並びごとに覚える
const boundsKept = new WeakMap<readonly Point[], Bounds>()

function boundsOf(pts: readonly Point[]): Bounds {
  const hit = boundsKept.get(pts)
  if (hit) return hit
  const out = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, rect: { x: 0, y: 0, w: 0, h: 0 } }
  for (const p of pts) {
    out.x0 = Math.min(out.x0, p.x)
    out.y0 = Math.min(out.y0, p.y)
    out.x1 = Math.max(out.x1, p.x)
    out.y1 = Math.max(out.y1, p.y)
  }
  out.rect = { x: out.x0, y: out.y0, w: out.x1 - out.x0, h: out.y1 - out.y0 }
  boundsKept.set(pts, out)
  return out
}

// 外枠 b と o が重ならないか（触れるだけなら重なる）
const boundsApart = (b: Bounds, o: Bounds): boolean => o.x0 > b.x1 || o.x1 < b.x0 || o.y0 > b.y1 || o.y1 < b.y0

// 並べた数 sorted のうち、v より小さい物（orSame なら v 以下の物）の数
function countBelow(sorted: readonly number[], v: number, orSame: boolean): number {
  let lo = 0,
    hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const m = sorted[mid] as number
    if (m < v || (orSame && m === v)) lo = mid + 1
    else hi = mid
  }
  return lo
}

// 縦か横の区間 1 つが、線の点の並び lines と交わる数（base の pathTangle の crossings と同じ数え方）。
// 候補の形は同じ行や列をくり返し通るので、行や列ごとに、そこを横切る線の位置を並べて覚える
export function crossedBy(lines: readonly (readonly Point[])[]): SegmentCost {
  // 向きごとの、横切りうる区間（乗る座標と、始まりと終わり）。斜めの区間はそのまま
  const bars: Record<Axis, number[]> = { horizontal: [], vertical: [] }
  const slants: [Point, Point][] = []
  for (const pts of lines)
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1] as Point,
        q = pts[i] as Point
      if (p.x === q.x) bars.horizontal.push(p.x, Math.min(p.y, q.y), Math.max(p.y, q.y))
      else if (p.y === q.y) bars.vertical.push(p.y, Math.min(p.x, q.x), Math.max(p.x, q.x))
      else slants.push([p, q])
    }
  const kept: Record<Axis, Map<number, number[]>> = { horizontal: new Map(), vertical: new Map() }
  const crossedAt = (axis: Axis, at: number): number[] => {
    const hit = kept[axis].get(at)
    if (hit) return hit
    const on = bars[axis]
    const out: number[] = []
    for (let i = 0; i < on.length; i += 3)
      if (at > (on[i + 1] as number) && at < (on[i + 2] as number)) out.push(on[i] as number)
    out.sort((p, q) => p - q)
    kept[axis].set(at, out)
    return out
  }
  const point = (axis: Axis, at: number, v: number): Point =>
    axis === "horizontal" ? { x: v, y: at } : { x: at, y: v }
  return (axis, at, from, to) => {
    const row = crossedAt(axis, at)
    // 端で触れるだけの所は数えない
    const n =
      row.length === 0
        ? 0
        : Math.max(0, countBelow(row, Math.max(from, to), false) - countBelow(row, Math.min(from, to), true))
    if (slants.length === 0) return n
    const own = [point(axis, at, from), point(axis, at, to)]
    return slants.reduce((sum, s) => sum + pathTangle(own, s).crossings, n)
  }
}

// 線ごとの、もつれを減らす直しの覚え（線の id → 入力の鍵と選んだ形。null は選び直さなかった）
export type UntangleMemo = Map<string, { key: string; route: Route | null }>

// ほかの線と交わるか同じ所を走る線を、もつれの多い線から順に、もつれの少ない形にする（route.ts の cheaperRoute。ほかの箱を通らない候補から）。
// もつれは、交わる所の数と同じ所を走る線の数の和（base の pathTangle）で比べる。交わりを先に比べると、交わりを 1 つ減らすために同じ所を走る線を増やす形を選ぶため。
// 端を固定した側はその位置のまま、手で直した区間のある線と直線は動かさない。動かした端は、同じ形のほかの線の端と同じ所に置かない。
// 両端の形の文字の在る所 textRectsOf（ピクトの下の題など）を通る形は選ばない。自動の道はそこを避けないので、もつれの無い線が両端の題を通るのは直さない。
// 減らない線はそのまま。routed の route を置き換える
// memo があれば、線の入力・形と、外枠の重なるほかの線の形が前と同じ線は、前に選んだ形にする（ドラッグ中は、動かした形に関わる線だけ選び直す）
export function untangleLines(
  routed: Routed[],
  textRectsOf: (shape: string) => readonly Rect[],
  memo?: UntangleMemo,
): void {
  const near = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y) < SAME_END
  const live = routed.filter(x => x.route.arrangement !== "overlap")
  // 線 x の形 pts の、ほかの線 among とのもつれ（外枠の重ならない線は数えない）。most を超えたら、そこで数えるのをやめる
  const tangleOf = (x: Routed, pts: Point[], among: readonly Routed[] = live, most = Infinity) => {
    const b = boundsOf(pts)
    let n = 0
    for (const y of among) {
      if (y === x) continue
      const o = boundsOf(y.route.points)
      if (boundsApart(b, o)) continue
      const t = pathTangle(pts, y.route.points, o.rect)
      n += t.crossings + t.sameRuns
      if (n > most) break
    }
    return n
  }
  const order = live
    .map(x => ({ x, n: tangleOf(x, x.route.points) }))
    .filter(e => e.n > 0)
    .sort((p, q) => q.n - p.n)
    .slice(0, UNTANGLE_MAX)
  for (const { x } of order) {
    if (tangleOf(x, x.route.points) === 0) continue
    // 候補は、両端の箱と行く手の箱の範囲（scopeObstacles）の中を通るので、その範囲と今の形に掛かるほかの線だけが、もつれの数と選ぶ形を変える
    const reach = boundsOf([
      ...x.route.points,
      { x: x.input.a.x - 2 * LOOP_DEPTH, y: x.input.a.y - 2 * LOOP_DEPTH },
      { x: x.input.a.x + x.input.a.w + 2 * LOOP_DEPTH, y: x.input.a.y + x.input.a.h + 2 * LOOP_DEPTH },
      { x: x.input.b.x - 2 * LOOP_DEPTH, y: x.input.b.y - 2 * LOOP_DEPTH },
      { x: x.input.b.x + x.input.b.w + 2 * LOOP_DEPTH, y: x.input.b.y + x.input.b.h + 2 * LOOP_DEPTH },
      ...x.input.obstacles.flatMap(o => [
        { x: o.x - x.input.margin, y: o.y - x.input.margin },
        { x: o.x + o.w + x.input.margin, y: o.y + o.h + x.input.margin },
      ]),
    ])
    const reached = live.filter(y => y !== x && !boundsApart(reach, boundsOf(y.route.points)))
    const key = memo
      ? JSON.stringify([
          x.input,
          x.route.points,
          reached.map(y => [y.line.from, y.line.to, y.route.points]),
          textRectsOf(x.line.from),
          textRectsOf(x.line.to),
        ])
      : ""
    const hit = memo?.get(x.line.id)
    if (hit && hit.key === key) {
      if (hit.route) x.route = hit.route
      continue
    }
    const others = live.filter(y => y !== x)
    // 端の形のほかの線の端
    const takenAt = (box: string) =>
      others.flatMap(y => [
        ...(y.line.from === box ? [y.route.points[0] as Point] : []),
        ...(y.line.to === box ? [y.route.points[y.route.points.length - 1] as Point] : []),
      ])
    const atA = takenAt(x.line.from),
      atB = takenAt(x.line.to)
    const texts = [...textRectsOf(x.line.from), ...textRectsOf(x.line.to)]
    const by: CheaperBy = {
      cost: (pts, most) => tangleOf(x, pts, reached, most),
      crossed: crossedBy(reached.map(y => y.route.points)),
      freeStart: q => !atA.some(p => near(p, q)),
      freeEnd: q => !atB.some(p => near(p, q)),
      ok: pts => !texts.some(t => passes(pts, t)),
    }
    const better = cheaperRoute(x.input, x.route, by, UNTANGLE_EXTRA_BENDS)
    memo?.set(x.line.id, { key, route: better })
    if (better) x.route = better
  }
}
