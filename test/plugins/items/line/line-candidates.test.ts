// 線の候補の探し方（route-avoid.ts）を、位置の組み合わせを全部試す素直な探し方と照らす
import { expect, test } from "bun:test"
import type { Point } from "../../../../web/src/plugin-api"
import { passes, pathTangle, runsAlongAnyEdge, runsAlongEdge } from "../../../../web/src/plugins/base"
import type { Rect } from "../../../../web/src/plugins/items/line/geom"
import { cheaperRoute, route } from "../../../../web/src/plugins/items/line/route"
import {
  type Candidate,
  fewestCandidate,
  MAX_BENDS,
  routeCandidates,
} from "../../../../web/src/plugins/items/line/route-avoid"
import { endSide, fixedAts, fixedPlaces } from "../../../../web/src/plugins/items/line/route-ends"
import {
  type Axis,
  blockedByAny,
  LOOP_DEPTH,
  type RouteInput,
  shapePoints,
} from "../../../../web/src/plugins/items/line/route-shape"
import { crossedBy } from "../../../../web/src/plugins/items/line/spread"

const MARGIN = 12

// 決まった並びの乱数（0〜n-1）
const randomOf = (seed: number) => {
  let s = (seed * 2654435761) >>> 0
  return (n: number) => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 1013) >>> 0
    return (s >>> 8) % n
  }
}

// 升目に少しずらして置いた箱の、最初の 2 つを結ぶ線の入力
function inputOf(seed: number): RouteInput {
  const r = randomOf(seed)
  const cells = Array.from({ length: 12 }, (_, i) => i).sort(() => r(3) - 1)
  const boxes: Rect[] = cells
    .slice(0, 5)
    .map(c => ({ x: (c % 4) * 110 + r(20), y: Math.floor(c / 4) * 80 + r(20), w: 60 + r(20), h: 40 }))
  const [a, b, ...obstacles] = boxes as [Rect, Rect, ...Rect[]]
  return {
    a,
    b,
    elbow: true,
    via: null,
    obstacles,
    margin: MARGIN,
    exitAt: r(3) === 0 ? r(100) / 100 : null,
    enterAt: r(3) === 0 ? r(100) / 100 : null,
  }
}

const lengthOf = (pts: Point[]) =>
  pts.slice(1).reduce((n, q, i) => n + Math.abs(q.x - pts[i]!.x) + Math.abs(q.y - pts[i]!.y), 0)

// 途中の区間の位置を全部組み合わせて形にし、箱を通る物・縁を走る物・端の詰まった物を除いた、折れ目が bends 本の形の点の並び
function everyShape(r: RouteInput, bends: number): Point[][] {
  const { a, b, obstacles } = r
  const at = fixedAts(r)
  const fixed = fixedPlaces(r)
  const coords = (k: "x" | "y", s: "w" | "h") => {
    const lo = { x: Math.min(a.x, b.x) - MARGIN, y: Math.min(a.y, b.y) - MARGIN }
    const hi = { x: Math.max(a.x + a.w, b.x + b.w) + MARGIN, y: Math.max(a.y + a.h, b.y + b.h) + MARGIN }
    const near = obstacles.filter(o => o.x < hi.x && o.x + o.w > lo.x && o.y < hi.y && o.y + o.h > lo.y)
    const [p, q] = a[k] < b[k] ? [a, b] : [b, a]
    return [
      ...new Set(
        [
          ...[a, b].flatMap(o => [o[k] - LOOP_DEPTH, o[k] + o[s] + LOOP_DEPTH]),
          ...near.flatMap(o => [o[k] - MARGIN, o[k] + o[s] + MARGIN]),
          ...(q[k] > p[k] + p[s] ? [(p[k] + p[s] + q[k]) / 2] : []),
        ].map(Math.round),
      ),
    ]
  }
  const sets = { horizontal: coords("x", "w"), vertical: coords("y", "h") }
  const out: Point[][] = []
  for (const exit of ["horizontal", "vertical"] as Axis[])
    for (const enter of ["horizontal", "vertical"] as Axis[]) {
      if ((exit === enter) !== (bends % 2 === 0)) continue
      let vias: number[][] = [[]]
      for (let i = 0; i < bends - 1; i++) {
        const set = sets[(i % 2 === 0) === (exit === "horizontal") ? "horizontal" : "vertical"]
        vias = vias.flatMap(v => set.map(x => [...v, x]))
      }
      for (const via of vias) {
        const pts = shapePoints(a, b, { exit, enter, via }, at)
        if (!pts || pts.length !== bends + 2) continue
        if (lengthOf(pts.slice(0, 2)) < MARGIN || lengthOf(pts.slice(-2)) < MARGIN) continue
        if (obstacles.some(o => passes(pts, o) || runsAlongEdge(pts, o))) continue
        if (fixed.a && endSide(a, pts, false) !== fixed.a.side) continue
        if (fixed.b && endSide(b, pts, true) !== fixed.b.side) continue
        out.push(pts)
      }
    }
  return out
}

// 点の並びと、ほかの箱の一番近い距離
const clearanceOf = (pts: Point[], obstacles: Rect[]) =>
  Math.min(
    ...obstacles.flatMap(o =>
      pts.slice(1).map((q, i) => {
        const p = pts[i]!
        const dx = Math.max(o.x - Math.max(p.x, q.x), 0, Math.min(p.x, q.x) - (o.x + o.w))
        const dy = Math.max(o.y - Math.max(p.y, q.y), 0, Math.min(p.y, q.y) - (o.y + o.h))
        return Math.hypot(dx, dy)
      }),
    ),
  )

test("候補は、位置の組み合わせを全部試して残る形と同じ", () => {
  let found = 0
  for (let seed = 1; seed <= 40; seed++) {
    const r = inputOf(seed)
    for (let bends = 1; bends <= MAX_BENDS; bends++) {
      const got: Candidate[] = []
      routeCandidates(r, bends, c => got.push(c))
      expect(got.map(c => c.points)).toEqual(everyShape(r, bends))
      for (const c of got) expect(c).toMatchObject({ bends, length: lengthOf(c.points) })
      found += got.length
    }
  }
  expect(found).toBeGreaterThan(500)
})

test("選ぶ形は、全部の候補から、折れ目の少ない・短い・ほかの箱から離れた・先に挙げた順に選んだ形と同じ", () => {
  let picked = 0
  for (let seed = 1; seed <= 80; seed++) {
    const r = inputOf(seed)
    const lists = Array.from({ length: MAX_BENDS }, (_, i) => everyShape(r, i + 1))
    // 0.5 までの差は同じ長さとみなす
    const want = (lists.find(l => l.length > 0) ?? []).reduce<Point[] | null>((best, pts) => {
      if (!best) return pts
      const d = lengthOf(pts) - lengthOf(best)
      if (d < -0.5) return pts
      return Math.abs(d) <= 0.5 && clearanceOf(pts, r.obstacles) > clearanceOf(best, r.obstacles) ? pts : best
    }, null)
    const best = fewestCandidate(r, MAX_BENDS)
    expect(best?.points ?? null).toEqual(want)
    if (!best) continue
    picked++
    // 折れ目の上限が足りなければ見つからない
    expect(fewestCandidate(r, best.bends - 1)).toBeNull()
  }
  expect(picked).toBeGreaterThan(40)
})

test("箱の並びをまとめて確かめる答えは、箱を 1 つずつ確かめた答えと同じ（斜めの線・長さ 0 の区間も）", () => {
  const r = randomOf(5)
  const count = { runs: 0, blocked: 0, clear: 0 }
  for (let i = 0; i < 60; i++) {
    const boxes: Rect[] = Array.from({ length: 6 }, () => ({ x: r(30) * 8, y: r(30) * 8, w: 40 + r(5), h: 30 + r(5) }))
    for (let k = 0; k < 30; k++) {
      const pts: Point[] = [{ x: r(60) * 5, y: r(60) * 5 }]
      for (let n = 0; n < 4; n++) {
        const p = pts[pts.length - 1]!
        const turn = r(8)
        if (turn === 0) pts.push({ x: r(60) * 5, y: r(60) * 5 })
        else pts.push(turn % 2 ? { x: r(60) * 5, y: p.y } : { x: p.x, y: r(60) * 5 })
      }
      const runs = boxes.some(o => runsAlongEdge(pts, o))
      const blocked = runs || boxes.some(o => passes(pts, o))
      expect(runsAlongAnyEdge(pts, boxes)).toBe(runs)
      expect(blockedByAny(pts, boxes)).toBe(blocked)
      if (runs) count.runs++
      if (blocked) count.blocked++
      else count.clear++
    }
  }
  expect(count.runs).toBeGreaterThan(100)
  expect(count.blocked - count.runs).toBeGreaterThan(100)
  expect(count.clear).toBeGreaterThan(100)
})

// 折れ線を count 本（10 本に 1 本は斜めの線）
const linesOf = (r: (n: number) => number, count: number): Point[][] =>
  Array.from({ length: count }, (_, i) => {
    const pts: Point[] = [{ x: r(90) * 5, y: r(50) * 5 }]
    if (i % 10 === 9) return [...pts, { x: r(90) * 5, y: r(50) * 5 }]
    for (let n = 0; n < 3; n++) {
      const p = pts[pts.length - 1]!
      pts.push(n % 2 ? { x: r(90) * 5, y: p.y } : { x: p.x, y: r(50) * 5 })
    }
    return pts
  })

test("区間ごとの交わりの数は、点の並びで数えた交わりの数と同じ（端で触れるだけの所は数えない）", () => {
  const r = randomOf(11)
  let crossings = 0
  for (let i = 0; i < 40; i++) {
    const lines = linesOf(r, 12)
    const crossed = crossedBy(lines)
    for (let k = 0; k < 40; k++) {
      const [at, from, to] = [r(50) * 5, r(90) * 5, r(90) * 5]
      const level: Point[] = [
        { x: from, y: at },
        { x: to, y: at },
      ]
      const upright = level.map(p => ({ x: p.y, y: p.x }))
      const count = (pts: Point[]) => lines.reduce((n, l) => n + pathTangle(pts, l).crossings, 0)
      expect(crossed("horizontal", at, from, to)).toBe(count(level))
      expect(crossed("vertical", at, from, to)).toBe(count(upright))
      crossings += count(level)
    }
  }
  expect(crossings).toBeGreaterThan(500)
})

test("もつれの少ない形は、途中で候補を外しても、全部の候補から選んだ物と同じ", () => {
  let changed = 0
  let held = 0
  // もつれを数えた回数（外したとき・全部のとき）。外す仕組みが働かなくなると、結果は同じまま遅くなる
  const counted = { pruned: 0, whole: 0 }
  for (let seed = 1; seed <= 150; seed++) {
    const input = inputOf(seed)
    const base = route(input)
    const r = randomOf(seed + 1000)
    const others = linesOf(r, 8)
    // 端を置けない所: 今の形の端（3 回に 1 回ずつ）
    const taken = [r(3) === 0 ? base.points[0]! : null, r(3) === 0 ? base.points[base.points.length - 1]! : null]
    const free = (i: 0 | 1) => (p: Point) => !taken[i] || Math.hypot(p.x - taken[i].x, p.y - taken[i].y) >= 6
    const costIn = (by: keyof typeof counted) => (pts: Point[]) => {
      counted[by]++
      return others.reduce((n, l) => {
        const t = pathTangle(pts, l)
        return n + t.crossings + t.sameRuns
      }, 0)
    }
    const ends = { freeStart: free(0), freeEnd: free(1) }
    const pruned = cheaperRoute(
      input,
      base,
      { cost: costIn("pruned"), crossed: crossedBy(others), ...ends, ok: () => true },
      2,
    )
    const anywhere = { freeStart: () => true, freeEnd: () => true }
    const okEnds = (pts: Point[]) => free(0)(pts[0]!) && free(1)(pts[pts.length - 1]!)
    const whole = cheaperRoute(input, base, { cost: costIn("whole"), crossed: () => 0, ...anywhere, ok: okEnds }, 2)
    expect(pruned?.points).toEqual(whole?.points)
    if (whole) changed++
    if (whole && (taken[0] || taken[1])) held++
  }
  expect(changed).toBeGreaterThan(30)
  expect(held).toBeGreaterThan(10)
  expect(counted.pruned).toBeLessThan(counted.whole / 2)
})

test("Z 字の中棒は、真ん中から 4 ずつずらした、箱を通らない一番近い位置に置く", () => {
  const r = randomOf(21)
  const flipped = (o: Rect): Rect => ({ x: o.y, y: o.x, w: o.h, h: o.w })
  let moved = 0
  for (let i = 0; i < 600; i++) {
    const upright = i % 2 === 1
    // 横に出入りする形で作り、縦は x と y を入れ替える。箱は 2 つとも斜めに離れている
    const level = {
      a: { x: 0, y: 200, w: 60, h: 40 },
      b: { x: 200 + r(120), y: r(2) ? 60 : 340, w: 60, h: 40 },
      others: Array.from({ length: 1 + r(4) }, () => ({
        x: 50 + r(220),
        y: 40 + r(320),
        w: 10 + r(40),
        h: 10 + r(60),
      })),
    }
    const [a, b] = upright ? [flipped(level.a), flipped(level.b)] : [level.a, level.b]
    const obstacles = upright ? level.others.map(flipped) : level.others
    const at = { exitAt: (1 + r(9)) / 10, enterAt: (1 + r(9)) / 10 }
    const axis: Axis = upright ? "vertical" : "horizontal"
    const [from, to] = [60, level.b.x]
    const mid = (from + to) / 2
    const clear = (m: number) => {
      const pts = shapePoints(a, b, { exit: axis, enter: axis, via: [m] }, at)
      return !!pts && !blockedByAny(pts, obstacles)
    }
    const places: number[] = []
    for (let d = 0; mid + d <= to - MARGIN; d += 4) places.push(mid + d, mid - d)
    const best = places.find(clear)
    if (best === undefined) continue
    // 端の位置を、箱のふちを左上から時計回りに一周した割合に直す（出る辺は右か下、入る辺は左か上）
    const around = (o: Rect, length: number) => length / (2 * (o.w + o.h))
    const exitAt = upright ? around(a, a.w + a.h + a.w * (1 - at.exitAt)) : around(a, a.w + a.h * at.exitAt)
    const enterAt = upright ? around(b, b.w * at.enterAt) : around(b, 2 * b.w + b.h + b.h * (1 - at.enterAt))
    const got = route({ a, b, elbow: true, via: null, obstacles, margin: MARGIN, exitAt, enterAt })
    expect(got.shape?.via[0]).toBeCloseTo(best, 6)
    if (best !== mid) moved++
  }
  expect(moved).toBeGreaterThan(100)
})
