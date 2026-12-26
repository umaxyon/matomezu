// Bezier curve on a slide: points with optional curve grips, the path, the tight frame, and edits of the points.
// Points are fractions of the frame (the frame's top-left is 0,0 and bottom-right is 1,1). Grips may lie outside the frame.

import type { Point, Rect, Size } from "../../../plugin-api"
import { clamp } from "../../base"
import { pointsOnPaper, roundRect } from "./rect"

const MIN_CURVE = 8

export const MAX_CURVE_POINTS = 200
const CURVE_RANGE = { min: -100, max: 100 } as const

export type CurveJoin = "open" | "closed"
type CurveKind = "corner" | "smooth"

export interface CurveGrip {
  x: number
  y: number
}

export interface CurvePoint {
  x: number
  y: number
  kind: CurveKind
  in?: CurveGrip
  out?: CurveGrip
}

export interface PenPoint {
  at: Point
  kind: CurveKind
  in?: Point
  out?: Point
}

const round3 = (n: number) => Math.round(n * 1000) / 1000
const keep = (n: number) => round3(clamp(n, CURVE_RANGE.min, CURVE_RANGE.max))

export const curveJoinOf = (props: Readonly<Record<string, unknown>>): CurveJoin =>
  props.join === "closed" ? "closed" : "open"

export const curvePointsOf = (props: Readonly<Record<string, unknown>>): CurvePoint[] =>
  Array.isArray(props.points) ? (props.points as CurvePoint[]) : []

function keptGrip(p: CurveGrip): CurveGrip {
  return { x: keep(p.x), y: keep(p.y) }
}

function keptPoint(p: CurvePoint): CurvePoint {
  return {
    x: keep(p.x),
    y: keep(p.y),
    kind: p.kind === "smooth" ? "smooth" : "corner",
    ...(p.in ? { in: keptGrip(p.in) } : {}),
    ...(p.out ? { out: keptGrip(p.out) } : {}),
  }
}

const atSize = (p: Point, size: Size): Point => ({ x: p.x * size.w, y: p.y * size.h })

function cubic(a: Point, b: Point, c: Point, d: Point, t: number): Point {
  const u = 1 - t
  return {
    x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
    y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
  }
}

function segmentControls(from: CurvePoint, to: CurvePoint, size: Size): [Point, Point, Point, Point] {
  const a = atSize(from, size)
  const d = atSize(to, size)
  const b = from.out ? atSize(from.out, size) : a
  const c = to.in ? atSize(to.in, size) : d
  return [a, b, c, d]
}

function extrema(p0: number, p1: number, p2: number, p3: number): number[] {
  const a = -p0 + 3 * p1 - 3 * p2 + p3
  const b = 2 * (p0 - 2 * p1 + p2)
  const c = p1 - p0
  const ts: number[] = []
  if (Math.abs(a) < 1e-9) {
    if (Math.abs(b) > 1e-9) ts.push(-c / b)
  } else {
    const disc = b * b - 4 * a * c
    if (disc >= 0) {
      const s = Math.sqrt(disc)
      ts.push((-b + s) / (2 * a), (-b - s) / (2 * a))
    }
  }
  return ts.filter(t => t > 0 && t < 1)
}

function includeCubic(
  box: { minX: number; minY: number; maxX: number; maxY: number },
  pts: [Point, Point, Point, Point],
) {
  const [a, b, c, d] = pts
  const consider = (p: Point) => {
    box.minX = Math.min(box.minX, p.x)
    box.minY = Math.min(box.minY, p.y)
    box.maxX = Math.max(box.maxX, p.x)
    box.maxY = Math.max(box.maxY, p.y)
  }
  consider(a)
  consider(d)
  for (const t of extrema(a.x, b.x, c.x, d.x)) consider(cubic(a, b, c, d, t))
  for (const t of extrema(a.y, b.y, c.y, d.y)) consider(cubic(a, b, c, d, t))
}

export function curveBounds(points: readonly CurvePoint[], join: CurveJoin, size: Size): Rect {
  if (points.length === 0) return { x: 0, y: 0, w: size.w, h: size.h }
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  const last = join === "closed" ? points.length : points.length - 1
  for (let i = 0; i < last; i++) {
    const from = points[i]
    const to = points[(i + 1) % points.length]
    if (!from || !to) continue
    includeCubic(box, segmentControls(from, to, size))
  }
  if (!Number.isFinite(box.minX)) {
    const p = atSize(points[0] ?? { x: 0, y: 0 }, size)
    return { x: p.x, y: p.y, w: 0, h: 0 }
  }
  return { x: box.minX, y: box.minY, w: box.maxX - box.minX, h: box.maxY - box.minY }
}

export function curvePath(points: readonly CurvePoint[], join: CurveJoin, size: Size): string {
  const first = points[0]
  if (!first) return ""
  const start = atSize(first, size)
  let d = `M ${start.x} ${start.y}`
  const last = join === "closed" ? points.length : points.length - 1
  for (let i = 0; i < last; i++) {
    const from = points[i]
    const to = points[(i + 1) % points.length]
    if (!from || !to) continue
    const [, b, c, end] = segmentControls(from, to, size)
    d += ` C ${b.x} ${b.y} ${c.x} ${c.y} ${end.x} ${end.y}`
  }
  if (join === "closed") d += " Z"
  return d
}

export function paperPath(points: readonly PenPoint[], join: CurveJoin, hover: Point | null): string {
  if (points.length === 0) return ""
  const drawn: CurvePoint[] = points.map(p => ({
    x: p.at.x,
    y: p.at.y,
    kind: p.kind,
    ...(p.in ? { in: p.in } : {}),
    ...(p.out ? { out: p.out } : {}),
  }))
  if (hover && join === "open") {
    const last = drawn.at(-1)
    if (last) drawn.push({ x: hover.x, y: hover.y, kind: "corner" })
  }
  return curvePath(drawn, join, { w: 1, h: 1 })
}

function mapPoint(p: CurvePoint, rect: Rect, next: Rect): CurvePoint {
  const map = (g: CurveGrip): CurveGrip =>
    keptGrip({
      x: next.w === 0 ? 0.5 : (rect.x + g.x * rect.w - next.x) / next.w,
      y: next.h === 0 ? 0.5 : (rect.y + g.y * rect.h - next.y) / next.h,
    })
  return keptPoint({
    x: next.w === 0 ? 0.5 : (rect.x + p.x * rect.w - next.x) / next.w,
    y: next.h === 0 ? 0.5 : (rect.y + p.y * rect.h - next.y) / next.h,
    kind: p.kind,
    ...(p.in ? { in: map(p.in) } : {}),
    ...(p.out ? { out: map(p.out) } : {}),
  })
}

// Points and grips of a placed curve, turned onto the paper (rotation applied)
function curvePointsOnPaper(rect: Rect, rotation: number, points: readonly CurvePoint[]): CurvePoint[] {
  return points.map(p => {
    const [at] = pointsOnPaper(rect, rotation, [p])
    const grip = (g: CurveGrip | undefined) => {
      if (!g) return undefined
      const [q] = pointsOnPaper(rect, rotation, [g])
      return q
    }
    const inn = grip(p.in)
    const out = grip(p.out)
    return {
      x: at?.x ?? p.x,
      y: at?.y ?? p.y,
      kind: p.kind,
      ...(inn ? { in: inn } : {}),
      ...(out ? { out } : {}),
    }
  })
}

// Fit paper-space points (stored as if the frame were 1×1, like a pen placement) into a tight axis-aligned frame
function fittedCurveOnPaper(
  points: readonly CurvePoint[],
  join: CurveJoin,
  min: number = MIN_CURVE,
): { rect: Rect; points: CurvePoint[] } {
  return fittedCurve({ x: 0, y: 0, w: 1, h: 1 }, points, join, min)
}

// Fit a placed curve after an edit, dropping rotation so the paper look stays
export function refittedCurve(
  rect: Rect,
  rotation: number,
  points: readonly CurvePoint[],
  join: CurveJoin,
  min: number = MIN_CURVE,
): { rect: Rect; points: CurvePoint[] } {
  return fittedCurveOnPaper(curvePointsOnPaper(rect, rotation, points), join, min)
}

export function fittedCurve(
  rect: Rect,
  points: readonly CurvePoint[],
  join: CurveJoin,
  min: number = MIN_CURVE,
): { rect: Rect; points: CurvePoint[] } {
  const size = { w: rect.w, h: rect.h }
  const box = curveBounds(points, join, size)
  const w = Math.max(box.w, min)
  const h = Math.max(box.h, min)
  const next = {
    x: Math.round(rect.x + box.x - (w - box.w) / 2),
    y: Math.round(rect.y + box.y - (h - box.h) / 2),
    w: Math.round(w),
    h: Math.round(h),
  }
  return { rect: next, points: points.map(p => mapPoint(p, rect, next)) }
}

export function placedCurve(
  points: readonly PenPoint[],
  join: CurveJoin,
  min: number = MIN_CURVE,
): { rect: Rect; props: { points: CurvePoint[]; join?: CurveJoin } } | null {
  if (points.length < 2) return null
  const paper: CurvePoint[] = points.map(p => ({
    x: p.at.x,
    y: p.at.y,
    kind: p.kind,
    ...(p.in ? { in: p.in } : {}),
    ...(p.out ? { out: p.out } : {}),
  }))
  const fitted = fittedCurve({ x: 0, y: 0, w: 1, h: 1 }, paper, join, min)
  return {
    rect: fitted.rect,
    props: { points: fitted.points, ...(join === "closed" ? { join } : {}) },
  }
}

export function withSmoothGrips(point: PenPoint, drag: Point): PenPoint {
  const dx = drag.x - point.at.x
  const dy = drag.y - point.at.y
  if (Math.hypot(dx, dy) < 1) return { at: point.at, kind: "corner" }
  return {
    at: point.at,
    kind: "smooth",
    out: { x: point.at.x + dx, y: point.at.y + dy },
    in: { x: point.at.x - dx, y: point.at.y - dy },
  }
}

function opposite(anchor: Point, grip: Point): Point {
  return { x: anchor.x * 2 - grip.x, y: anchor.y * 2 - grip.y }
}

export function movedCurveHandle(
  points: readonly CurvePoint[],
  handle: { point: number; grip?: "in" | "out" },
  to: Point,
): CurvePoint[] {
  return points.map((p, i) => {
    if (i !== handle.point) return p
    if (!handle.grip) {
      const dx = to.x - p.x
      const dy = to.y - p.y
      return keptPoint({
        ...p,
        x: to.x,
        y: to.y,
        ...(p.in ? { in: { x: p.in.x + dx, y: p.in.y + dy } } : {}),
        ...(p.out ? { out: { x: p.out.x + dx, y: p.out.y + dy } } : {}),
      })
    }
    const next = { ...p, [handle.grip]: keptGrip(to) }
    if (p.kind === "smooth") {
      const other = handle.grip === "in" ? "out" : "in"
      next[other] = keptGrip(opposite(p, to))
    }
    return keptPoint(next)
  })
}

export function toggledKind(point: CurvePoint, prev: CurvePoint | undefined, next: CurvePoint | undefined): CurvePoint {
  if (point.kind === "smooth")
    return keptPoint({ x: point.x, y: point.y, kind: "corner", in: point.in, out: point.out })
  const from = prev ?? next ?? point
  const to = next ?? prev ?? point
  const dx = (to.x - from.x) / 6
  const dy = (to.y - from.y) / 6
  return keptPoint({
    x: point.x,
    y: point.y,
    kind: "smooth",
    in: point.in ?? { x: point.x - dx, y: point.y - dy },
    out: point.out ?? { x: point.x + dx, y: point.y + dy },
  })
}

function splitCubic(
  pts: [Point, Point, Point, Point],
  t: number,
): { left: [Point, Point, Point, Point]; mid: Point; right: [Point, Point, Point, Point] } {
  const lerp = (a: Point, b: Point): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  const [a, b, c, d] = pts
  const ab = lerp(a, b)
  const bc = lerp(b, c)
  const cd = lerp(c, d)
  const abc = lerp(ab, bc)
  const bcd = lerp(bc, cd)
  const mid = lerp(abc, bcd)
  return { left: [a, ab, abc, mid], mid, right: [mid, bcd, cd, d] }
}

function nearestOnCurve(
  points: readonly CurvePoint[],
  join: CurveJoin,
  size: Size,
  at: Point,
): { index: number; t: number; dist: number } | null {
  if (points.length < 2) return null
  let best: { index: number; t: number; dist: number } | null = null
  const last = join === "closed" ? points.length : points.length - 1
  for (let i = 0; i < last; i++) {
    const from = points[i]
    const to = points[(i + 1) % points.length]
    if (!from || !to) continue
    const seg = segmentControls(from, to, size)
    for (let s = 1; s < 24; s++) {
      const t = s / 24
      const p = cubic(...seg, t)
      const dist = Math.hypot(p.x - at.x, p.y - at.y)
      if (!best || dist < best.dist) best = { index: i, t, dist }
    }
  }
  return best
}

export function addedCurvePoint(
  points: readonly CurvePoint[],
  join: CurveJoin,
  size: Size,
  at: Point,
): CurvePoint[] | null {
  if (points.length >= MAX_CURVE_POINTS) return null
  const hit = nearestOnCurve(points, join, size, at)
  if (!hit) return null
  const from = points[hit.index]
  const to = points[(hit.index + 1) % points.length]
  if (!from || !to) return null
  const { left, mid, right } = splitCubic(segmentControls(from, to, size), hit.t)
  const asFrac = (p: Point): CurveGrip =>
    keptGrip({ x: size.w === 0 ? 0.5 : p.x / size.w, y: size.h === 0 ? 0.5 : p.y / size.h })
  const nextFrom = keptPoint({ ...from, out: asFrac(left[1]) })
  const inserted = keptPoint({
    x: asFrac(mid).x,
    y: asFrac(mid).y,
    kind: "smooth",
    in: asFrac(left[2]),
    out: asFrac(right[1]),
  })
  const nextTo = keptPoint({ ...to, in: asFrac(right[2]) })
  const copy = points.map((p, i) => (i === hit.index ? nextFrom : i === (hit.index + 1) % points.length ? nextTo : p))
  copy.splice(hit.index + 1, 0, inserted)
  return copy
}

export function removedCurvePoint(points: readonly CurvePoint[], index: number): CurvePoint[] | null {
  if (points.length <= 2 || index < 0 || index >= points.length) return null
  return points.filter((_, i) => i !== index)
}

// A placed curve without the point at index: the frame that fits the rest and the props to write (null: the point cannot be removed)
export function curveWithoutPoint(
  rect: Rect,
  rotation: number,
  props: Readonly<Record<string, unknown>>,
  index: number,
): { rect: Rect; props: { points: CurvePoint[]; rotation: null } } | null {
  const points = removedCurvePoint(curvePointsOf(props), index)
  if (!points) return null
  const fitted = refittedCurve(rect, rotation, points, curveJoinOf(props))
  return { rect: roundRect(fitted.rect), props: { points: fitted.points, rotation: null } }
}

// The point the open curve's end arrow aims from: the last in-grip, else the previous out-grip, else the previous point
export function curveEndFrom(points: readonly CurvePoint[], size: Size): Point | null {
  const last = points.at(-1)
  const prev = points.at(-2)
  if (!last) return null
  if (last.in) return atSize(last.in, size)
  if (prev?.out) return atSize(prev.out, size)
  if (prev) return atSize(prev, size)
  return null
}

// Minimap polyline: sample each cubic, and close the loop when the curve is closed
export function curveMinimapPoints(points: readonly CurvePoint[], join: CurveJoin, rect: Rect): Point[] {
  if (points.length === 0) return []
  const size = { w: rect.w, h: rect.h }
  const out: Point[] = []
  const last = join === "closed" ? points.length : points.length - 1
  for (let i = 0; i < last; i++) {
    const from = points[i]
    const to = points[(i + 1) % points.length]
    if (!from || !to) continue
    const seg = segmentControls(from, to, size)
    const steps = 8
    for (let s = 0; s < steps; s++) {
      const p = cubic(...seg, s / steps)
      out.push({ x: rect.x + p.x, y: rect.y + p.y })
    }
  }
  const end = join === "closed" ? points[0] : points.at(-1)
  if (end) out.push({ x: rect.x + end.x * rect.w, y: rect.y + end.y * rect.h })
  return out
}

// An open curve has no fill; a closed curve has no end arrow
export function settledCurveProps(props: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const next = { ...props }
  if (curveJoinOf(next) === "closed") delete next.endHead
  else delete next.fill
  return next
}

export function curveHandlePoints(
  points: readonly CurvePoint[],
): { point: number; grip?: "in" | "out"; at: CurveGrip }[] {
  const out: { point: number; grip?: "in" | "out"; at: CurveGrip }[] = []
  points.forEach((p, point) => {
    out.push({ point, at: { x: p.x, y: p.y } })
    if (p.in) out.push({ point, grip: "in", at: p.in })
    if (p.out) out.push({ point, grip: "out", at: p.out })
  })
  return out
}
