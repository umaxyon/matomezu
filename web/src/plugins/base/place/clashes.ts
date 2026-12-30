// 描いた物どうしのかぶり（純粋な関数）: 形どうしの重なり・線が形を横切る所・線が形の縁に沿って走る所・線が両端の形（とその先祖）の文字の在る所を通る所・
// 線どうしが同じ所を走る所・線どうしが交わる所・文字の在る所（線のキャプションの札など）がほかの物にかぶる所。
// AI に見せる重なり（ai-look/overlaps.ts）と、並べ方の点数（tangle.ts）が同じ判定を使う。
// 形は描いた四角、形の中の文字の在る所は形の定義の partRectsOf、つなぐものの通り道と文字の在る所は定義の drawnPathsOf で見る（どれも base が拡張ポイントに書き足した物）。
// 横切り・縁を走る・交わるは、つなぐものの道筋の計算が形を避けるのと同じ判定（passes.ts）で見る。2 つの物の組は 1 件にし、ページに置いた順で先の物を id にする

import type { CoreCatalog } from "../../../core/core-catalog"
import type { ConnectorData, ShapeData } from "../../../core/def/item"
import type { Point, Rect } from "../../../core/geom"
import { byConnector, type ItemPage, walkShapes } from "../../../core/placed"
import { settingsAt } from "../book-settings"
import type { ShownLines } from "../text/word-break"
import type { PartRect } from "./items"
import { crossPointsOf, endOwners, runsAlongEdge, segmentPasses, segmentsApart, segmentsCross } from "./passes"
import { allRectsOf, NO_SHAPE_DEF, type PortArea, portAreasOf, shapeDefOf } from "./placed"

// かぶりの種類: 形どうし・線が形を横切る・線が形の縁を走る・線が両端の形の文字の在る所を通る・線どうしが同じ所を走る・線どうしが交わる・
// 文字の在る所がほかの物にかぶる
export type ClashKind =
  | "shapes"
  | "crosses-shape"
  | "edge-run"
  | "over-end-text"
  | "same-run"
  | "crosses-line"
  | "text-over"

// かぶり 1 つ: 物の id とその中の所（検索単位の名前。物そのものなら無い）が、ほかの物 over とその中の所 overPart にかぶる。
// at はかぶった所を囲む四角（紙の座標）
export interface Clash {
  kind: ClashKind
  id: string
  part?: string
  over: string
  overPart?: string
  at: Rect
}

// 縁に触れるだけの物は数えない（passes.ts と同じく、縁から 1 の内側で見る）
const EDGE = 1
// 2 本の線が「同じ所を走る」とみなす、区間どうしの隔たり（線の太さほど。これより離れていれば 2 本に見える）
const SAME_LINE = 2
// 同じ所を走る長さがこれより短ければ数えない（端で触れるだけ・折れ目で一瞬かすめるだけの物）
const RUN_MIN = 8

// 置いた形 1 つ: 描いた四角（紙の座標）と、文字の在る所（紙の座標）と、中に持つ形の id
interface Body {
  attached?: boolean
  nests?: boolean
  id: string
  rect: Rect
  parts: readonly PartRect[]
  ancestors: readonly string[]
}

// 描いたつなぐもの 1 つ: 通り道と文字の在る所（紙の座標）と描いた行と、外す形（両端の形とその先祖）と、両端の先祖（文字の在る所が重なっても数えない）
export interface Path {
  id: string
  points: readonly Point[]
  parts: readonly PartRect[]
  shownLines: readonly ShownLines[]
  ends: ReadonlySet<string>
  enclosing: ReadonlySet<string>
}

// 2 つの四角がかぶる所（縁に触れるだけなら null）
function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const w = Math.min(a.x + a.w, b.x + b.w) - x
  const h = Math.min(a.y + a.h, b.y + b.h) - y
  return w > EDGE && h > EDGE ? { x, y, w, h } : null
}

// 四角を全部囲む四角
function around(rects: readonly Rect[]): Rect {
  const x = Math.min(...rects.map(r => r.x))
  const y = Math.min(...rects.map(r => r.y))
  return {
    x,
    y,
    w: Math.max(...rects.map(r => r.x + r.w)) - x,
    h: Math.max(...rects.map(r => r.y + r.h)) - y,
  }
}

// 区間 p→q を囲む四角
const segmentBox = (p: Point, q: Point): Rect => ({
  x: Math.min(p.x, q.x),
  y: Math.min(p.y, q.y),
  w: Math.abs(q.x - p.x),
  h: Math.abs(q.y - p.y),
})

// 区間を囲む四角と r の重なる所（縦か横の区間は幅か高さが 0 なので、縁に触れるかは見ずに切り取るだけ）
function clipBox(p: Point, q: Point, r: Rect): Rect {
  const b = segmentBox(p, q)
  const x = Math.max(b.x, r.x)
  const y = Math.max(b.y, r.y)
  return {
    x,
    y,
    w: Math.max(0, Math.min(b.x + b.w, r.x + r.w) - x),
    h: Math.max(0, Math.min(b.y + b.h, r.y + r.h) - y),
  }
}

// 点の並びの外枠
function outlineOf(pts: readonly Point[]): Rect {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (const { x, y } of pts) {
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

// 点の並びごとの外枠の覚え。同じ線を、たくさんの線や形の候補と比べるので（渡す並びは書き換えない）
const outlinesKept = new WeakMap<readonly Point[], Rect>()
function outlineKeptOf(pts: readonly Point[]): Rect {
  const hit = outlinesKept.get(pts)
  if (hit) return hit
  const out = outlineOf(pts)
  outlinesKept.set(pts, out)
  return out
}

// 四角 a と b が、隔たり gap より離れているか
const outlinesApart = (a: Rect, b: Rect, gap: number): boolean =>
  a.x + a.w + gap < b.x || b.x + b.w + gap < a.x || a.y + a.h + gap < b.y || b.y + b.h + gap < a.y

const segments = (pts: readonly Point[]): [Point, Point][] => pts.slice(1).map((q, i) => [pts[i] as Point, q])

// 通り道 pts が四角 r を通る所を囲む四角（通らなければ null）
function crossing(pts: readonly Point[], r: Rect): Rect | null {
  const hits = segments(pts).flatMap(([p, q]) => (segmentPasses(p, q, r) ? [clipBox(p, q, r)] : []))
  return hits.length > 0 ? around(hits) : null
}

// 2 つの区間が同じ所を走る所（向きがそろい、隔たりが SAME_LINE 以内で、RUN_MIN 以上かさなる。無ければ null）
function sameRun(p: Point, q: Point, s: Point, t: Point): Rect | null {
  // 隔たりは SAME_LINE まで（丸めの差で外さないよう、1 広く見る）
  if (segmentsApart(p, q, s, t, SAME_LINE + 1)) return null
  const dx = q.x - p.x
  const dy = q.y - p.y
  const len = Math.hypot(dx, dy)
  if (len === 0 || Math.hypot(t.x - s.x, t.y - s.y) === 0) return null
  const ux = dx / len
  const uy = dy / len
  // s と t の、p→q の線からの隔たりと、p→q の向きに沿った位置
  const off = (v: Point) => Math.abs((v.x - p.x) * uy - (v.y - p.y) * ux)
  const along = (v: Point) => (v.x - p.x) * ux + (v.y - p.y) * uy
  if (off(s) > SAME_LINE || off(t) > SAME_LINE) return null
  const lo = Math.max(0, Math.min(along(s), along(t)))
  const hi = Math.min(len, Math.max(along(s), along(t)))
  if (hi - lo < RUN_MIN) return null
  return segmentBox({ x: p.x + ux * lo, y: p.y + uy * lo }, { x: p.x + ux * hi, y: p.y + uy * hi })
}

// 2 本の通り道が同じ所を走る所を囲む四角（無ければ null）
function runTogether(a: readonly Point[], b: readonly Point[]): Rect | null {
  const runs: Rect[] = []
  for (let i = 1; i < a.length; i++)
    for (let j = 1; j < b.length; j++) {
      const at = sameRun(a[i - 1] as Point, a[i] as Point, b[j - 1] as Point, b[j] as Point)
      if (at) runs.push(at)
    }
  return runs.length > 0 ? around(runs) : null
}

// 2 本の通り道のもつれ: 交わる所の数（crossPointsOf と同じ数え方）と、同じ所を走るか（1 か 0）。並べ方の点数（tangle.ts）と、線が交わりを減らす直し（line の spread.ts）が同じ数え方を使う。
// 線の形の候補ごとに呼ぶので、離れた区間の組は 1 度で両方から外す
export function pathTangle(a: readonly Point[], b: readonly Point[]): { crossings: number; sameRuns: number } {
  let crossings = 0
  let sameRuns = 0
  const near = SAME_LINE + 1
  const o = outlineKeptOf(b)
  for (let i = 1; i < a.length; i++) {
    const p = a[i - 1] as Point
    const q = a[i] as Point
    // 区間 p→q を囲む四角を near 広げた物（離れているかは segmentsApart と同じ比べ方。組ごとに測り直さないよう、ここで 1 度だけ求める）
    const x0 = (p.x < q.x ? p.x : q.x) - near,
      x1 = (p.x < q.x ? q.x : p.x) + near,
      y0 = (p.y < q.y ? p.y : q.y) - near,
      y1 = (p.y < q.y ? q.y : p.y) + near
    if (x0 > o.x + o.w || o.x > x1 || y0 > o.y + o.h || o.y > y1) continue
    let s = b[0] as Point
    for (let j = 1; j < b.length; j++) {
      const t = b[j] as Point
      const from = s
      s = t
      if ((from.x < x0 && t.x < x0) || (from.x > x1 && t.x > x1)) continue
      if ((from.y < y0 && t.y < y0) || (from.y > y1 && t.y > y1)) continue
      // 縦どうし・横どうしの区間は交わらず、縦と横の区間は同じ所を走らない
      const level = p.y === q.y,
        upright = p.x === q.x,
        otherLevel = from.y === t.y,
        otherUpright = from.x === t.x
      const parallel = (level && otherLevel) || (upright && otherUpright)
      const square = (level && otherUpright) || (upright && otherLevel)
      if (!parallel && segmentsCross(p, q, from, t)) crossings++
      if (sameRuns === 0 && !square && sameRun(p, q, from, t)) sameRuns = 1
    }
  }
  return { crossings, sameRuns }
}

// 物の中の、四角 at にかぶる文字の在る所の名前（無ければ undefined: 物そのもの）
const partOver = (parts: readonly PartRect[], at: Rect): string | undefined =>
  parts.find(p => intersect(p.rect, at) !== null)?.part

// 物の中の、通り道 pts が通る文字の在る所の名前（無ければ undefined: 物そのもの）
const partCrossed = (parts: readonly PartRect[], pts: readonly Point[]): string | undefined =>
  parts.find(p => crossing(pts, p.rect) !== null)?.part

const clash = (
  kind: ClashKind,
  id: string,
  part: string | undefined,
  over: string,
  overPart: string | undefined,
  at: Rect,
): Clash => ({
  kind,
  id,
  ...(part === undefined ? {} : { part }),
  over,
  ...(overPart === undefined ? {} : { overPart }),
  at,
})

// 置いた形（どの深さも、置いた順に。背景は入れない）
function bodiesOf(catalog: CoreCatalog, page: ItemPage, areas: ReadonlyMap<string, PortArea>): Body[] {
  return walkShapes(page).flatMap(({ shape }) => {
    const area = areas.get(shape.id)
    if (!area) return []
    const def = shapeDefOf(catalog, shape.item)
    const rect: Rect = { x: area.x, y: area.y, w: area.w, h: area.h }
    const local = def !== NO_SHAPE_DEF && def.partRectsOf ? def.partRectsOf(shape as ShapeData, rect) : []
    const parts = local.map(p => ({ part: p.part, rect: { ...p.rect, x: rect.x + p.rect.x, y: rect.y + p.rect.y } }))
    return [
      {
        attached: !!shape.edgeAttachment,
        nests: def !== NO_SHAPE_DEF && def.capabilities.includes("nests"),
        id: shape.id,
        rect,
        parts,
        ancestors: area.ancestors ?? [],
      },
    ]
  })
}

// 描いたつなぐもの（置いた順に）
function pathsOf(catalog: CoreCatalog, page: ItemPage, areas: ReadonlyMap<string, PortArea>): Path[] {
  const setting = settingsAt(catalog, page)
  return byConnector(catalog, page).flatMap(([def, list]) => {
    const ends = new Map(list.map(c => [c.id, c]))
    return (def.drawnPathsOf?.(list as ConnectorData[], areas, setting) ?? []).flatMap(d => {
      const c = ends.get(d.id)
      if (!c) return []
      const own = [c.from, c.to]
      const owners = endOwners(own, areas)
      return [
        {
          ...d,
          shownLines: d.shownLines ?? [],
          ends: owners,
          enclosing: new Set([...owners].filter(id => !own.includes(id))),
        },
      ]
    })
  })
}

// ページに描いた物: 置いた形と、描いたつなぐもの（どちらも置いた順）
export interface Drawn {
  bodies: readonly Body[]
  paths: readonly Path[]
}

// 前に測ったページの描いた物（台帳ごと、ページのオブジェクトごと。ページのデータは書き換えないので、同じオブジェクトなら同じ答え）。
// AI に見せる重なりと語の途中の折り返しが、同じページの線の道筋の計算を 1 回で済ませる
const drawnKept = new WeakMap<CoreCatalog, WeakMap<ItemPage, Drawn>>()

// ページ page に描いた物
export function drawnOf(catalog: CoreCatalog, page: ItemPage): Drawn {
  const kept = drawnKept.get(catalog) ?? new WeakMap<ItemPage, Drawn>()
  drawnKept.set(catalog, kept)
  const have = kept.get(page)
  if (have) return have
  const areas = portAreasOf(catalog, page, allRectsOf(catalog, page))
  const drawn = { bodies: bodiesOf(catalog, page, areas), paths: pathsOf(catalog, page, areas) }
  kept.set(page, drawn)
  return drawn
}

// ページ page の、かぶり（clashesIn）
export const clashesOf = (catalog: CoreCatalog, page: ItemPage): Clash[] => clashesIn(drawnOf(catalog, page))

// 描いた物の、かぶり（形どうし → 線が形を横切るか縁を走る → 線が両端の形の文字の在る所を通る → 線どうし → 線の文字の在る所がほかの物にかぶる、の順に。それぞれ置いた順）
export function clashesIn({ bodies, paths }: Drawn): Clash[] {
  const found: Clash[] = []
  // 形どうし（中に持つ形と、その中の形は数えない）
  bodies.forEach((a, i) => {
    for (const b of bodies.slice(i + 1)) {
      // 縁をまたぐ部分は意図した重なり。囲みの文字を隠したときだけ知らせる。
      const holder = a.attached && b.nests ? b : b.attached && a.nests ? a : null
      if (!holder && (a.ancestors.includes(b.id) || b.ancestors.includes(a.id))) continue
      const at = intersect(a.rect, b.rect)
      if (at && holder && !partOver(holder.parts, at)) continue
      if (at) found.push(clash("shapes", a.id, partOver(a.parts, at), b.id, partOver(b.parts, at), at))
    }
  })
  // 線ごとの外枠。ページの線と形を組ごとに比べるので、外枠が離れた組は測らない
  const outlines = paths.map(l => outlineOf(l.points))
  // 線が形を横切る（両端の形とその先祖は、線がその枠を越えて出るので数えない）。横切らなければ、縁を走るかを見る
  paths.forEach((l, i) => {
    const o = outlines[i] as Rect
    for (const b of bodies) {
      if (l.ends.has(b.id)) continue
      const at = outlinesApart(o, b.rect, 0) ? null : crossing(l.points, b.rect)
      if (at) found.push(clash("crosses-shape", l.id, undefined, b.id, partCrossed(b.parts, l.points), at))
      else if (runsAlongEdge(l.points, b.rect)) found.push(clash("edge-run", l.id, undefined, b.id, undefined, b.rect))
    }
  })
  // 線が両端の形とその先祖の、文字の在る所を通る（線は枠を越えて出るが、見出しなどの字の上は通らない）
  for (const l of paths) {
    for (const b of bodies) {
      if (!l.ends.has(b.id)) continue
      for (const p of b.parts) {
        const at = crossing(l.points, p.rect)
        if (at) found.push(clash("over-end-text", l.id, undefined, b.id, p.part, at))
      }
    }
  }
  // 線どうしが同じ所を走る・交わる
  paths.forEach((a, i) => {
    paths.forEach((b, j) => {
      if (j <= i || outlinesApart(outlines[i] as Rect, outlines[j] as Rect, SAME_LINE)) return
      const at = runTogether(a.points, b.points)
      if (at) found.push(clash("same-run", a.id, undefined, b.id, undefined, at))
      const cross = crossPointsOf(a.points, b.points)
      if (cross.length > 0)
        found.push(
          clash("crosses-line", a.id, undefined, b.id, undefined, around(cross.map(c => ({ ...c, w: 0, h: 0 })))),
        )
    })
  })
  // 線の文字の在る所が、形（両端の形も。両端の先祖は、線ごと中に在るので数えない）・ほかの線・ほかの線の文字の在る所にかぶる
  paths.forEach((l, i) => {
    for (const p of l.parts) {
      for (const b of bodies) {
        if (l.enclosing.has(b.id)) continue
        const at = intersect(p.rect, b.rect)
        if (at) found.push(clash("text-over", l.id, p.part, b.id, partOver(b.parts, at), at))
      }
      paths.forEach((o, j) => {
        if (j === i) return
        const at = crossing(o.points, p.rect)
        if (at) found.push(clash("text-over", l.id, p.part, o.id, undefined, at))
        // 文字の在る所どうしは、組の先の線から 1 度だけ
        for (const q of j > i ? o.parts : []) {
          const both = intersect(p.rect, q.rect)
          if (both) found.push(clash("text-over", l.id, p.part, o.id, q.part, both))
        }
      })
    }
  })
  return found
}

// ページ page のつなぐものごとの、文字の在る所（キャプションなど）の一番大きい幅と高さ（文字の無いつなぐものは 0）。
// 文字の在る所の名前は検索単位の名前なので、どのつなぐものも検索単位（定義の search）が空なら文字は無く、道筋を測らない
export function pathTextSizes(catalog: CoreCatalog, page: ItemPage): Map<string, { w: number; h: number }> {
  const kinds = byConnector(catalog, page)
  if (kinds.every(([def, list]) => def.search && list.every(c => def.search?.piecesOf(c as never).length === 0)))
    return new Map(kinds.flatMap(([, list]) => list.map(c => [c.id, { w: 0, h: 0 }] as const)))
  return new Map(
    drawnOf(catalog, page).paths.map(p => [
      p.id,
      { w: Math.max(0, ...p.parts.map(q => q.rect.w)), h: Math.max(0, ...p.parts.map(q => q.rect.h)) },
    ]),
  )
}
