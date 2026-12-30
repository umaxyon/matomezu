// 線の道筋（点の並び）を決める。画面に依存しない純粋な関数。
// 線の両端は、自由（自動）か固定（箱のふちの上の 1 点。exitAt / enterAt に、ふちを左上から時計回りに一周した割合で持つ）。
// 固定の点からは辺も決まる（下の辺の上の点なら下から出入りする）。出入りの向きをデータに持たない。
// 手で直した via は、両端が固定のときだけ持つ（向きは固定の端の辺から決まる）。引けるあいだはそのまま使う
// 折れ線の形と、形から作る点の並びは route-shape.ts、ほかの箱を避ける候補は route-avoid.ts

import type { Point } from "../../../plugin-api"
import type { Side } from "../../base"
import { centerOf, overlapSpan, type Rect } from "./geom"
import {
  type Candidate,
  type CandidateEnds,
  fewestCandidate,
  lengthOf,
  MAX_BENDS,
  routeCandidates,
  type SegmentCost,
  straightJoint,
  viaCombos,
} from "./route-avoid"
import { axisOfSide, endSide, fixedPlaces, fixedPoint, placeOf, vertexOf } from "./route-ends"
import {
  type Axis,
  blockedByAny,
  clipToward,
  type EndMemory,
  type EndPlace,
  type EndsAt,
  endCoord,
  flip,
  LOOP_DEPTH,
  passesAny,
  type RouteInput,
  type RouteShape,
  type Segment,
  segmentsOf,
  shapePoints,
  zMiddle,
} from "./route-shape"
import { perimeter } from "./selfloop"

export type { Rect }

// 2 つの箱の並び。横に並ぶ、縦に並ぶ、斜め、重なっている
type Arrangement = "side" | "stack" | "diagonal" | "overlap"

// 線の端をつまんで動かせる道（箱のふち一周。割合は exitAt / enterAt と同じ）
interface EndPaths {
  exit: Point[]
  enter: Point[]
}

// データに書き戻すこと（描画の側ではデータを書き換えない。graph が受け取って直す。箱や線をドラッグしている間は、離すまで待つ）
interface RouteFix {
  clearVia?: boolean // 手で直した via を消す（もう引けない、端が自由になった）
}

export interface Route {
  points: Point[]
  arrangement: Arrangement
  shape: RouteShape | null // 折れ線の形（直線や、まっすぐ結んだ箱どうしなら null）
  segments: Segment[] // ドラッグで動かせる途中の区間
  ends: EndPaths // 線の端をつまんで動かせる道
  memory: EndMemory | null // 自由な端を描いた辺と位置（折れ線だけ。次に描くときに渡すと保つ）
  bends: number // 折れ目の数
  through: boolean // 描いた線がほかの箱（obstacles）を通るか（避ける道が見つからなかった、直線、手で直した形。配置の戦略が箱を動かし直す手がかり）
  fix: RouteFix
}

// 片方の隙間がもう片方のこれだけより小さければ、L 字ではなく Z 字にする
const ELBOW_Z_RATIO = 1 / 3
// Z 字の中棒の位置を探すときの刻み
const BEND_STEP = 4
// 自由な端が前に描いた辺と位置を保つ形で引くときの、折れ目の数の上限（端を動かすより折れ目を増やす）
const STICKY_BENDS = 3

// 2 つの箱の並び。横に並ぶ（上下の範囲が重なり、左右に離れている）、縦に並ぶ、斜め、重なっている
function arrangementOf(a: Rect, b: Rect): Arrangement {
  const [y0, y1] = overlapSpan(a, b, "y"),
    [x0, x1] = overlapSpan(a, b, "x")
  const yOverlap = y1 > y0,
    xOverlap = x1 > x0
  return yOverlap && xOverlap ? "overlap" : yOverlap ? "side" : xOverlap ? "stack" : "diagonal"
}

// ---- 道筋 ----

// 線の道筋を決める。
// - 重なっている箱どうしは、端どうし（自由なら中心どうしを結ぶ線と縁の交点）をまっすぐ結ぶ
// - 直線は、固定の端はその点、自由な端は相手へ向けた点（横か縦に並ぶならまっすぐ、斜めなら中心どうし）
// - 折れ線は、手で直した via（両端が固定のとき）→ 前に描いた辺と位置（memory。STICKY_BENDS まで）→ 一番よい形、の順
export function route(r: RouteInput): Route {
  const { a, b } = r
  const arrangement = arrangementOf(a, b)
  const fix: RouteFix = {}
  const ends: EndPaths = { exit: perimeter(a), enter: perimeter(b) }
  const fa = fixedPoint(a, r.exitAt, r.aVertex),
    fb = fixedPoint(b, r.enterAt, r.bVertex)
  let out: Route
  if (arrangement === "overlap" || !r.elbow) {
    const points =
      arrangement === "overlap"
        ? [fa ?? clipToward(a, centerOf(b)), fb ?? clipToward(b, centerOf(a))]
        : straightPoints(r, arrangement, fa, fb)
    if (r.via) fix.clearVia = true
    out = { points, arrangement, shape: null, segments: [], ends, memory: null, bends: 0, through: false, fix }
  } else {
    out = elbowRoute(r, arrangement, fix)
  }
  out.through = passesAny(out.points, r.obstacles)
  return out
}

// 直線の両端
function straightPoints(
  r: RouteInput,
  arr: "side" | "stack" | "diagonal",
  fa: Point | null,
  fb: Point | null,
): Point[] {
  const { a, b } = r
  if (fa && fb) return [fa, fb]
  if (fa) return [fa, toward(b, r.bVertex, fa, arr)]
  if (fb) return [toward(a, r.aVertex, fb, arr), fb]
  let [p, q] =
    arr === "diagonal"
      ? [clipToward(a, centerOf(b)), clipToward(b, centerOf(a))]
      : (alignedPoints(a, b, arr) as [Point, Point])
  if (r.aVertex) p = vertexOf(a, p)
  if (r.bVertex) q = vertexOf(b, q)
  // 片方だけひし形なら、もう一方（普通の箱）の端を頂点へ向ける
  if (r.aVertex && !r.bVertex) q = toward(b, false, p, arr)
  if (r.bVertex && !r.aVertex) p = toward(a, false, q, arr)
  return [p, q]
}

// 自由な端を、相手の端 v へ向けて置く。横（縦）に並び、v が自分の高さ（横の範囲）にあればまっすぐ、そうでなければ中心から v へ向かう線と
// 縁の交点。ひし形なら、その点に一番近い頂点
function toward(r: Rect, vertex: boolean | undefined, v: Point, arr: string): Point {
  let p: Point
  if (arr === "side" && v.y > r.y && v.y < r.y + r.h) p = { x: v.x > r.x ? r.x + r.w : r.x, y: v.y }
  else if (arr === "stack" && v.x > r.x && v.x < r.x + r.w) p = { x: v.x, y: v.y > r.y ? r.y + r.h : r.y }
  else p = clipToward(r, v)
  return vertex ? vertexOf(r, p) : p
}

// 端の条件。side が決まっていればその辺から（null は自由）、at が決まっていれば辺の上のその割合（null は自動）
interface EndSpec {
  side: Side | null
  at: number | null
}

// 線の端が、箱 r のどの辺にあるか（端の点 p が辺の上になければ null）
export function sideAt(r: Rect, p: Point): Side | null {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5
  if (near(p.y, r.y)) return "t"
  if (near(p.y, r.y + r.h)) return "b"
  if (near(p.x, r.x)) return "l"
  if (near(p.x, r.x + r.w)) return "r"
  return null
}

function elbowRoute(r: RouteInput, arrangement: Arrangement, fix: RouteFix): Route {
  const { a, b } = r
  const fixed = fixedPlaces(r)
  // ひし形の自由な端は、どの辺でも真ん中（頂点）
  const hard = (f: EndPlace | null, vertex: boolean | undefined): EndSpec =>
    f ?? { side: null, at: vertex ? 0.5 : null }
  const ha = hard(fixed.a, r.aVertex),
    hb = hard(fixed.b, r.bVertex)
  const finish = (out: Route): Route => {
    out.fix = fix
    out.memory = memoryOf(r, out.points)
    return out
  }

  // 手で直した形（両端が固定のときだけ）。引けなくなったら消す
  if (r.via) {
    if (fixed.a && fixed.b) {
      const shape = { exit: axisOfSide(fixed.a.side), enter: axisOfSide(fixed.b.side), via: r.via }
      const pts = shapePoints(a, b, shape, { exitAt: fixed.a.at, enterAt: fixed.b.at })
      if (pts && endSide(a, pts, false) === fixed.a.side && endSide(b, pts, true) === fixed.b.side) {
        return finish(drawn(r, arrangement, shape, pts))
      }
    }
    fix.clearVia = true
  }

  // 自由な端は、前に描いた辺と位置を保つ（折れ目 STICKY_BENDS まで）。だめなら辺だけ保つ。それもだめなら一番よい形
  const m = r.memory
  const soft = (
    h: EndSpec,
    f: EndPlace | null,
    mem: EndPlace | null | undefined,
    vertex: boolean | undefined,
    keepAt: boolean,
  ): EndSpec => (f || !mem ? h : { side: mem.side, at: vertex ? 0.5 : keepAt ? mem.at : null })
  if (m && ((!fixed.a && m.exit) || (!fixed.b && m.enter))) {
    for (const keepAt of [true, false]) {
      const sa = soft(ha, fixed.a, m.exit, r.aVertex, keepAt),
        sb = soft(hb, fixed.b, m.enter, r.bVertex, keepAt)
      const out = fit(r, arrangement, sa, sb, STICKY_BENDS, r.obstacles)
      if (out) return finish(out)
    }
  }
  const out =
    fit(r, arrangement, ha, hb, MAX_BENDS, r.obstacles) ??
    fit(r, arrangement, ha, hb, MAX_BENDS, []) ??
    autoRoute(r, arrangement, ha, hb)
  return finish(out)
}

// 描いた点の並び pts の、自由な端の辺と位置（固定の端は null）
function memoryOf(r: RouteInput, pts: Point[]): EndMemory {
  const fixed = fixedPlaces(r)
  return {
    exit: fixed.a ? null : placeOf(r.a, pts[0] as Point, endSide(r.a, pts, false)),
    enter: fixed.b ? null : placeOf(r.b, pts[pts.length - 1] as Point, endSide(r.b, pts, true)),
  }
}

// fewestRoute の答えの覚え（入力の JSON → 形）。答えは入力だけで決まり、返した形を誰も書き換えないので、同じ入力には同じ物を返す。
// 線を描くたびに（AI のアクションのあとの重なりの知らせなど、描く側の覚えを持たない所でも）全部の線の候補を探し直すと、
// ほかの箱を回り込む線の候補探しが毎回かかるため。古い物から捨てる
const FEWEST_KEPT = 2000
const fewestKept = new Map<string, Route>()

// 折れ目の一番少ない形: 一番よい形（route）より折れ目の少ない候補があれば、その候補（斜めに並ぶ形どうしを Z 字でなく L 字で結ぶ）。
// 折れ線でない・手で直した区間がある・重なっている箱どうしなら、一番よい形のまま
export function fewestRoute(r: RouteInput): Route {
  const key = JSON.stringify(r)
  const kept = fewestKept.get(key)
  if (kept) return kept
  const made = fewestRouteOf(r)
  fewestKept.set(key, made)
  if (fewestKept.size > FEWEST_KEPT) fewestKept.delete(fewestKept.keys().next().value as string)
  return made
}

function fewestRouteOf(r: RouteInput): Route {
  const base = route(r)
  if (!r.elbow || r.via || base.arrangement === "overlap") return base
  // 採るのは折れ目が一番よい形より少ない候補だけなので、それより折れ目の多い候補は探さない
  const best = fewestCandidate(r, Math.min(MAX_BENDS, base.bends - 1))
  if (!best || best.bends >= base.bends) return base
  const out = drawn(r, base.arrangement, best.shape, best.points)
  out.fix = base.fix
  out.memory = memoryOf(r, out.points)
  return out
}

// cheaperRoute が 1 つの折れ目の数で試す、途中の区間の位置の組み合わせの上限。行く手にほかの箱が多いと、折れ目の多い形の組み合わせが急に増え、
// AI のアクションが時間切れになるため。時間で切ると、画面と常駐で違う形になるので、数で切る
export const CHEAPER_COMBOS_MAX = 10_000

// cheaperRoute の選び方
export interface CheaperBy {
  // 下げる点数（ほかの線と交わる数など）。most を超えると分かったら、数え終えずに most より大きい数を返してよい
  cost: (pts: Point[], most: number) => number
  // 縦か横の区間 1 つの点数。cost は、形の区間ごとのこの数の和より小さくならない
  crossed: SegmentCost
  // 始点・終点をそこに置いてよいか
  freeStart: (p: Point) => boolean
  freeEnd: (p: Point) => boolean
  // 選んでよい形か（端のほかの条件）
  ok: (pts: Point[]) => boolean
}

// 点数 by.cost を下げる形。候補（ほかの箱を通らない形。固定の端はその位置）のうち、by の条件を満たし、base より点数の小さい形を、
// 折れ目の少ない方から探し（base より extra 本まで）、見つかった折れ目の数の中で、点数の小さい方、同じなら短い方。
// 無ければ null（折れ線でない・手で直した区間がある・重なっている箱どうしも null）。
// 組み合わせが CHEAPER_COMBOS_MAX を超える折れ目の数からは探さない
export function cheaperRoute(r: RouteInput, base: Route, by: CheaperBy, extra: number): Route | null {
  if (!r.elbow || r.via || base.arrangement === "overlap") return null
  const now = by.cost(base.points, Infinity)
  let best = null as { c: Candidate; cost: number } | null
  // 点数 n と長さ length の形を採るか（今より点数が小さく、見つけた形と比べて点数が小さいか、同じで短い）
  const fits = (n: number, length: number) =>
    n < now && (!best || n < best.cost || (n === best.cost && length < best.c.length - 0.5))
  for (let k = 1; k <= Math.min(MAX_BENDS, base.bends + extra) && !best; k++) {
    if (viaCombos(r, k) > CHEAPER_COMBOS_MAX) break
    routeCandidates(
      r,
      k,
      c => {
        const [start, end] = [c.points[0] as Point, c.points[c.points.length - 1] as Point]
        if (!by.freeStart(start) || !by.freeEnd(end) || !by.ok(c.points)) return
        const n = by.cost(c.points, best ? best.cost : now)
        if (fits(n, c.length)) best = { c, cost: n }
      },
      { of: by.crossed, fits, freeStart: by.freeStart, freeEnd: by.freeEnd },
    )
  }
  if (!best) return null
  const out = drawn(r, base.arrangement, best.c.shape, best.c.points)
  out.fix = base.fix
  out.memory = memoryOf(r, out.points)
  return out
}

// 端 end（始点 exit か終点 enter）を辺 sides のどれかから出入りさせる形のうち、折れ目の一番少ない形（同じなら短い形）。
// もう一方の端の条件は変えない。折れ線でない・重なっている箱どうし・どの辺からも引けなければ null
export function routeOnSides(r: RouteInput, end: "exit" | "enter", sides: readonly Side[]): Route | null {
  const arrangement = arrangementOf(r.a, r.b)
  if (!r.elbow || arrangement === "overlap") return null
  const fixed = fixedPlaces(r)
  const hard = (f: EndPlace | null, vertex: boolean | undefined): EndSpec =>
    f ?? { side: null, at: vertex ? 0.5 : null }
  const ha = hard(fixed.a, r.aVertex),
    hb = hard(fixed.b, r.bVertex)
  let best: Route | null = null
  for (const side of sides) {
    const spec: EndSpec = { side, at: (end === "exit" ? r.aVertex : r.bVertex) ? 0.5 : null }
    const sa = end === "exit" ? spec : ha,
      sb = end === "enter" ? spec : hb
    // 自動の形が条件を満たしても、折れ目のもっと少ない候補があればそちらにする。前の辺の形より折れ目の多い形は採らないので探さない
    const auto = fitAuto(r, arrangement, sa, sb, MAX_BENDS, r.obstacles)
    const most = Math.min(auto?.bends ?? MAX_BENDS, best?.bends ?? MAX_BENDS)
    const fewest = fewestCandidate(r, most, candidateEnds(r, sa, sb))
    for (const out of [auto, fewest && drawn(r, arrangement, fewest.shape, fewest.points)]) {
      if (!out) continue
      if (
        !best ||
        out.bends < best.bends ||
        (out.bends === best.bends && lengthOf(out.points) < lengthOf(best.points) - 0.5)
      )
        best = out
    }
  }
  if (best) best.memory = memoryOf(r, best.points)
  return best
}

// 端の条件 sa / sb を、候補の両端の条件にした物
const candidateEnds = ({ a, b }: RouteInput, sa: EndSpec, sb: EndSpec): CandidateEnds => ({
  at: { exitAt: sa.at, enterAt: sb.at },
  exit: sa.side ? axisOfSide(sa.side) : null,
  enter: sb.side ? axisOfSide(sb.side) : null,
  accept: pts => (!sa.side || endSide(a, pts, false) === sa.side) && (!sb.side || endSide(b, pts, true) === sb.side),
})

// 自動の形が、端の条件 sa / sb を満たし、折れ目が maxBends までで、obstacles を通らなければ、その形。だめなら null
function fitAuto(
  r: RouteInput,
  arrangement: Arrangement,
  sa: EndSpec,
  sb: EndSpec,
  maxBends: number,
  obstacles: Rect[],
): Route | null {
  const base = autoRoute({ ...r, obstacles }, arrangement, sa, sb)
  const fits = candidateEnds(r, sa, sb).accept?.(base.points) ?? true
  return fits && base.bends <= maxBends && !blockedByAny(base.points, obstacles) ? base : null
}

// 端の条件 sa / sb を満たす形。自動の形が満たせばそれ、だめなら候補から（折れ目 maxBends まで、obstacles を通らない）。無ければ null
function fit(
  r: RouteInput,
  arrangement: Arrangement,
  sa: EndSpec,
  sb: EndSpec,
  maxBends: number,
  obstacles: Rect[],
): Route | null {
  const auto = fitAuto(r, arrangement, sa, sb, maxBends, obstacles)
  if (auto) return auto
  const best = fewestCandidate({ ...r, obstacles }, maxBends, candidateEnds(r, sa, sb))
  return best ? drawn(r, arrangement, best.shape, best.points) : null
}

function drawn(r: RouteInput, arrangement: Arrangement, shape: RouteShape, points: Point[]): Route {
  return {
    points,
    arrangement,
    shape,
    segments: segmentsOf(r.a, r.b, shape, r.margin),
    ends: { exit: perimeter(r.a), enter: perimeter(r.b) },
    memory: null,
    bends: points.length - 2,
    through: false,
    fix: {},
  }
}

// まっすぐな 2 点の線（横か縦に並ぶ箱どうし）
function straightRoute(r: RouteInput, arrangement: Arrangement, points: Point[]): Route {
  return {
    points,
    arrangement,
    shape: null,
    segments: [],
    ends: { exit: perimeter(r.a), enter: perimeter(r.b) },
    memory: null,
    bends: 0,
    through: false,
    fix: {},
  }
}

// 自動の形。端の辺が決まっていればその向き（辺そのものは via の位置で決まるので、呼ぶ側で確かめる）、位置が決まっていればその位置
function autoRoute(r: RouteInput, arrangement: Arrangement, sa: EndSpec, sb: EndSpec): Route {
  const { a, b } = r
  const exit = sa.side ? axisOfSide(sa.side) : null,
    enter = sb.side ? axisOfSide(sb.side) : null
  let at: EndsAt = { exitAt: sa.at, enterAt: sb.at }
  // 自動の形がほかの箱を通るなら、通らない形を折れ目の少ない方から探す。見つからなければ自動の形のまま
  const avoided = (pts: Point[]): Route | null => {
    if (!blockedByAny(pts, r.obstacles)) return null
    const best = fewestCandidate(r, MAX_BENDS, { at, exit, enter })
    return best ? drawn(r, arrangement, best.shape, best.points) : null
  }

  if (arrangement === "side" || arrangement === "stack") {
    const across: Axis = arrangement === "side" ? "vertical" : "horizontal" // 並びと交わる向き。これで出入りすると外を回るコの字
    const along = flip(across)
    if (exit === across || enter === across) {
      // 片方の端が並びと交わる向きで、もう片方が違う向きか自由なら、折れ目の少ない形（L 字）を先に探す（ひし形の左右の頂点から、
      // 下の箱の上へ入るなど）。両端とも交わる向きなら、外を回るコの字
      if (exit !== enter) {
        const best = fewestCandidate(r, MAX_BENDS, { at, exit, enter })
        if (best) return drawn(r, arrangement, best.shape, best.points)
      }
      const shape = loopShape(a, b, arrangement)
      const pts = shapePoints(a, b, shape, at) ?? alignedPoints(a, b, arrangement)
      return avoided(pts) ?? drawn(r, arrangement, shape, pts)
    }
    // 自由な位置の端は、相手の端の位置（固定か、ひし形の頂点）とまっすぐ結べるならそこへ合わせる
    if (at.exitAt == null && at.enterAt != null) at = { ...at, exitAt: alignAt(a, b, along, at.enterAt) }
    if (at.enterAt == null && at.exitAt != null) at = { ...at, enterAt: alignAt(b, a, along, at.exitAt) }
    // 両端の位置が 0.5px 未満しか違わなければ（割合を丸めたずれ）、そろえてまっすぐにする
    if (
      at.exitAt != null &&
      at.enterAt != null &&
      Math.abs(endCoord(a, along, at.exitAt) - endCoord(b, along, at.enterAt)) < 0.5
    ) {
      at = { ...at, enterAt: alignAt(b, a, along, at.exitAt) ?? at.enterAt }
    }
    if (at.exitAt != null || at.enterAt != null) {
      // 位置が決まっていれば、向き合う辺の間の真ん中で折る Z 字（両端の位置がそろえば、まっすぐ）
      const shape: RouteShape = { exit: along, enter: along, via: [zMiddle(a, b, along)] }
      const pts = shapePoints(a, b, shape, at)
      if (pts) {
        const line = collapse(pts)
        if (line.length === 2) return avoided(line) ?? straightRoute(r, arrangement, line)
        return avoided(pts) ?? drawn(r, arrangement, shape, pts)
      }
    }
    const pts = alignedPoints(a, b, arrangement)
    return avoided(pts) ?? straightRoute(r, arrangement, pts)
  }

  const shape = elbowShape(a, b, exit, enter, r.obstacles, r.margin, at)
  const pts = shapePoints(a, b, shape, at) ?? [centerOf(a), centerOf(b)]
  return avoided(pts) ?? drawn(r, arrangement, shape, pts)
}

// 箱 r の、相手 o の端（o の辺の上の割合 oAt）とまっすぐ結べる位置（r の辺の上の割合）。結べなければ null
function alignAt(r: Rect, o: Rect, along: Axis, oAt: number): number | null {
  if (along === "horizontal") {
    const y = o.y + o.h * oAt
    return y > r.y && y < r.y + r.h ? (y - r.y) / r.h : null
  }
  const x = o.x + o.w * oAt
  return x > r.x && x < r.x + r.w ? (x - r.x) / r.w : null
}

// まっすぐ続く途中の点を除く
function collapse(pts: Point[]): Point[] {
  const out: Point[] = [pts[0] as Point]
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i] as Point
    if (out.length >= 2 && straightJoint(out[out.length - 2] as Point, out[out.length - 1] as Point, p))
      out[out.length - 1] = p
    else out.push(p)
  }
  return out
}

// 横（縦）に並ぶ箱どうしをまっすぐ結ぶ。重なる範囲の真ん中で水平（垂直）に
function alignedPoints(a: Rect, b: Rect, arr: "side" | "stack"): Point[] {
  if (arr === "side") {
    const [lo, hi] = overlapSpan(a, b, "y"),
      y = (lo + hi) / 2
    return a.x < b.x
      ? [
          { x: a.x + a.w, y },
          { x: b.x, y },
        ]
      : [
          { x: a.x, y },
          { x: b.x + b.w, y },
        ]
  }
  const [lo, hi] = overlapSpan(a, b, "x"),
    x = (lo + hi) / 2
  return a.y < b.y
    ? [
        { x, y: a.y + a.h },
        { x, y: b.y },
      ]
    : [
        { x, y: a.y },
        { x, y: b.y + b.h },
      ]
}

// 横に並ぶ箱どうしを上下の辺から（縦に並ぶなら左右の辺から）結ぶコの字。両方の箱の同じ側から出て外を回る。
// 回る道の短い方の側（同じなら下か右）。深さは LOOP_DEPTH
function loopShape(a: Rect, b: Rect, arr: "side" | "stack"): RouteShape {
  if (arr === "side") {
    const low = Math.max(a.y + a.h, b.y + b.h) + LOOP_DEPTH,
      high = Math.min(a.y, b.y) - LOOP_DEPTH
    const below = low - (a.y + a.h) + (low - (b.y + b.h)) <= a.y - high + (b.y - high)
    return { exit: "vertical", enter: "vertical", via: [below ? low : high] }
  }
  const rx = Math.max(a.x + a.w, b.x + b.w) + LOOP_DEPTH,
    lx = Math.min(a.x, b.x) - LOOP_DEPTH
  const right = rx - (a.x + a.w) + (rx - (b.x + b.w)) <= a.x - lx + (b.x - lx)
  return { exit: "horizontal", enter: "horizontal", via: [right ? rx : lx] }
}

// 斜めに離れた箱どうしの折れ線の形。始点・終点の向き（exit / enter）で決める:
// - 左右・左右: 横・縦・横の Z 字、上下・上下: 縦・横・縦の Z 字
// - 左右・上下: 横に出て縦に入る L 字、上下・左右: 縦に出て横に入る L 字
// - 自動のある端は、もう一方に合う形から、箱と箱の間の隙間（横 gx、縦 gy）で選ぶ: 片方の隙間がもう片方の 1/3
//   （ELBOW_Z_RATIO）より小さければ Z 字、それ以外は L 字（両方自動なら、隙間の大きい向きに先に出る）
// Z 字の中棒は、真ん中か、ほかの箱を避けた位置
function elbowShape(
  a: Rect,
  b: Rect,
  exit: Axis | null,
  enter: Axis | null,
  obstacles: Rect[],
  margin: number,
  at: EndsAt,
): RouteShape {
  const { x: acx, y: acy } = centerOf(a),
    { x: bcx, y: bcy } = centerOf(b)
  // 向き合う辺（a の出る辺と b の入る辺）の位置
  const ax = bcx > acx ? a.x + a.w : a.x,
    bx = bcx > acx ? b.x : b.x + b.w
  const ay = bcy > acy ? a.y + a.h : a.y,
    by = bcy > acy ? b.y : b.y + b.h
  const gx = Math.abs(bx - ax),
    gy = Math.abs(by - ay)
  const z = (axis: Axis): RouteShape => {
    const [from, to] = axis === "horizontal" ? [ax, bx] : [ay, by]
    const make = (m: number): RouteShape => ({ exit: axis, enter: axis, via: [m] })
    const facing = axis === "horizontal" ? bcx > acx === bx > ax : bcy > acy === by > ay
    const [out, into] = [endCoord(a, axis, at.exitAt), endCoord(b, axis, at.enterAt)]
    const bars = blockedBars(obstacles, axis, out, into, from, to, facing)
    return make(bendAt(from, to, m => shapePoints(a, b, make(m), at), bars, obstacles, margin))
  }
  const l = (first: Axis): RouteShape => ({ exit: first, enter: flip(first), via: [] })
  const nearlySide = gy < gx * ELBOW_Z_RATIO,
    nearlyStack = gx < gy * ELBOW_Z_RATIO
  if (exit && enter) return exit === enter ? z(exit) : l(exit)
  if (exit === "horizontal") return nearlySide ? z("horizontal") : l("horizontal")
  if (exit === "vertical") return nearlyStack ? z("vertical") : l("vertical")
  if (enter === "horizontal") return nearlySide ? z("horizontal") : l("vertical")
  if (enter === "vertical") return nearlyStack ? z("vertical") : l("horizontal")
  if (nearlySide) return z("horizontal")
  if (nearlyStack) return z("vertical")
  return l(gx >= gy ? "horizontal" : "vertical")
}

// Z 字の中棒を置くと、ほかの箱 obstacles の中を通る位置の範囲（始まりと終わりを交互に。両端は含まない）。線は axis の向きに、辺 from の位置 out から出て、
// 中棒で折れて、辺 to の位置 into へ入る。中を通るかは base の segmentPasses と同じく、縁から 1 の内側で見る。
// facing は、中棒が向き合う 2 辺の間に入るか（入らなければ、出入りの区間は見ずに中棒だけで決める）
function blockedBars(
  obstacles: readonly Rect[],
  axis: Axis,
  out: number,
  into: number,
  from: number,
  to: number,
  facing: boolean,
): number[] {
  const lo = Math.min(out, into),
    hi = Math.max(out, into)
  const bars: number[] = []
  for (const o of obstacles) {
    const [start, end, near, far] =
      axis === "horizontal"
        ? [o.x + 1, o.x + o.w - 1, o.y + 1, o.y + o.h - 1]
        : [o.y + 1, o.y + o.h - 1, o.x + 1, o.x + o.w - 1]
    if (lo !== hi && hi > near && lo < far) bars.push(start, end)
    if (!facing) continue
    // 出る区間（from〜中棒）と、入る区間（中棒〜to）
    if (out > near && out < far) {
      if (from < to && from < end) bars.push(start, Infinity)
      if (from > to && from > start) bars.push(-Infinity, end)
    }
    if (into > near && into < far) {
      if (from < to && to > start) bars.push(-Infinity, end)
      if (from > to && to < end) bars.push(start, Infinity)
    }
  }
  return bars
}

// Z 字の中棒を置く位置（向き合う 2 辺 from〜to の間）。
// 無ければ真ん中。真ん中だと線がほかの箱を通るなら、真ん中から外へ BEND_STEP ずつ試し、通らない一番近い位置。どこも通るなら真ん中
function bendAt(
  from: number,
  to: number,
  points: (m: number) => Point[] | null,
  bars: readonly number[], // 箱の中を通る中棒の位置（blockedBars）。線の点を作らずに外す
  obstacles: Rect[],
  margin: number,
): number {
  const lo = Math.min(from, to) + margin,
    hi = Math.max(from, to) - margin
  const mid = (from + to) / 2
  if (hi < lo) return mid
  const clear = (m: number) => {
    for (let i = 0; i < bars.length; i += 2) if (m > (bars[i] as number) && m < (bars[i + 1] as number)) return false
    const pts = points(m)
    return !!pts && !blockedByAny(pts, obstacles)
  }
  for (let d = 0; mid - d >= lo || mid + d <= hi; d += BEND_STEP) {
    if (mid + d <= hi && clear(mid + d)) return mid + d
    if (d && mid - d >= lo && clear(mid - d)) return mid - d
  }
  return mid
}
