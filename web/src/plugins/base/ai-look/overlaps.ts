// AI に見せる、重なった物（read_page に添える overlaps）: 形どうしの重なり・線が形を横切る所・線どうしが同じ所を走る所・文字の在る所（線のキャプションの札など）がほかの物にかぶる所。
// ページのタイプのプレゼンテーションの aiOverlaps が決める（無ければ添えない）。置いたアイテムで描くプレゼンテーション（紙など）は itemAiOverlaps を使う。
// 形は描いた四角、形の中の文字の在る所は形の定義の partRectsOf、つなぐものの通り道と文字の在る所は定義の drawnPathsOf で見る（どれも base が拡張ポイントに書き足した物）。
// 横切りは、つなぐものの道筋の計算が形を避けるのと同じ物差し（place/passes.ts）で見る。2 つの物の組は 1 件にし、ページに置いた順で先の物を id にする

import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import type { ConnectorData, ShapeData } from "../../../core/def/item"
import type { Point, Rect } from "../../../core/geom"
import { byConnector, type ItemPage, walkShapes } from "../../../core/placed"
import { settingsAt } from "../book-settings"
import type { PartRect } from "../place/items"
import { endOwners, segmentPasses } from "../place/passes"
import { allRectsOf, NO_SHAPE_DEF, type PortArea, portAreasOf, shapeDefOf } from "../place/placed"

// AI に見せる重なり 1 つ: 物の id とその中の所（検索単位の名前。物そのものなら無い）が、ほかの物 over とその中の所 overPart にかぶる。
// at はかぶった所を囲む四角（紙の座標）
export interface AiOverlap {
  id: string
  part?: string
  over: string
  overPart?: string
  at: Rect
}

declare module "../../../core/catalog" {
  interface PresentationExtras {
    // ページ page の、重なった物（無ければ添えない）
    aiOverlaps?(catalog: CoreCatalog, page: ItemPage): readonly AiOverlap[]
  }
}

// 重なった物を答えない（ページのタイプのプレゼンテーションが aiOverlaps を持たない）
export const NO_AI_OVERLAPS = "none"

// ページ page の、重なった物（ページのタイプのプレゼンテーションが aiOverlaps を持たなければ NO_AI_OVERLAPS）
export function aiOverlapsOfPage(catalog: CoreCatalog, page: ItemPage): readonly AiOverlap[] | typeof NO_AI_OVERLAPS {
  const aiOverlaps = catalog.presentations.get(pageType(catalog, page.type).presentation)?.aiOverlaps
  return aiOverlaps ? aiOverlaps(catalog, page) : NO_AI_OVERLAPS
}

// 縁に触れるだけの物は数えない（place/passes.ts と同じく、縁から 1 の内側で見る）
const EDGE = 1
// 2 本の線が「同じ所を走る」とみなす、区間どうしの隔たり（線の太さほど。これより離れていれば 2 本に見える）
const SAME_LINE = 2
// 同じ所を走る長さがこれより短ければ数えない（端で触れるだけ・折れ目で一瞬かすめるだけの物）
const RUN_MIN = 8

// 置いた形 1 つ: 描いた四角（紙の座標）と、文字の在る所（紙の座標）と、中に持つ形の id
interface Body {
  id: string
  rect: Rect
  parts: readonly PartRect[]
  ancestors: readonly string[]
}

// 描いたつなぐもの 1 つ: 通り道と文字の在る所（紙の座標）と、外す形（両端の形とその先祖）と、両端の先祖（文字の在る所が重なっても数えない）
interface Path {
  id: string
  points: readonly Point[]
  parts: readonly PartRect[]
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

const segments = (pts: readonly Point[]): [Point, Point][] => pts.slice(1).map((q, i) => [pts[i] as Point, q])

// 通り道 pts が四角 r を通る所を囲む四角（通らなければ null）
function crossing(pts: readonly Point[], r: Rect): Rect | null {
  const hits = segments(pts).flatMap(([p, q]) => (segmentPasses(p, q, r) ? [clipBox(p, q, r)] : []))
  return hits.length > 0 ? around(hits) : null
}

// 2 つの区間が同じ所を走る所（向きがそろい、隔たりが SAME_LINE 以内で、RUN_MIN 以上かさなる。無ければ null）
function sameRun([p, q]: [Point, Point], [s, t]: [Point, Point]): Rect | null {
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
  const sb = segments(b)
  const runs = segments(a).flatMap(sa => sb.flatMap(s => sameRun(sa, s) ?? []))
  return runs.length > 0 ? around(runs) : null
}

// 物の中の、四角 at にかぶる文字の在る所の名前（無ければ undefined: 物そのもの）
const partOver = (parts: readonly PartRect[], at: Rect): string | undefined =>
  parts.find(p => intersect(p.rect, at) !== null)?.part

// 物の中の、通り道 pts が通る文字の在る所の名前（無ければ undefined: 物そのもの）
const partCrossed = (parts: readonly PartRect[], pts: readonly Point[]): string | undefined =>
  parts.find(p => crossing(pts, p.rect) !== null)?.part

// かぶった所は小数 1 桁で見せる
const round = (v: number) => Math.round(v * 10) / 10

const overlap = (
  id: string,
  part: string | undefined,
  over: string,
  overPart: string | undefined,
  at: Rect,
): AiOverlap => ({
  id,
  ...(part === undefined ? {} : { part }),
  over,
  ...(overPart === undefined ? {} : { overPart }),
  at: { x: round(at.x), y: round(at.y), w: round(at.w), h: round(at.h) },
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
    return [{ id: shape.id, rect, parts, ancestors: area.ancestors ?? [] }]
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
      return [{ ...d, ends: owners, enclosing: new Set([...owners].filter(id => !own.includes(id))) }]
    })
  })
}

// 置いたアイテムの、重なった物（形どうし → 線が形を横切る → 線どうし → 線の文字の在る所がほかの物にかぶる、の順に。それぞれ置いた順）
export function itemAiOverlaps(catalog: CoreCatalog, page: ItemPage): AiOverlap[] {
  const areas = portAreasOf(catalog, page, allRectsOf(catalog, page))
  const bodies = bodiesOf(catalog, page, areas)
  const paths = pathsOf(catalog, page, areas)
  const found: AiOverlap[] = []
  // 形どうし（中に持つ形と、その中の形は数えない）
  bodies.forEach((a, i) => {
    for (const b of bodies.slice(i + 1)) {
      if (a.ancestors.includes(b.id) || b.ancestors.includes(a.id)) continue
      const at = intersect(a.rect, b.rect)
      if (at) found.push(overlap(a.id, partOver(a.parts, at), b.id, partOver(b.parts, at), at))
    }
  })
  // 線が形を横切る（両端の形とその先祖は、線がその枠を越えて出るので数えない）
  for (const l of paths) {
    for (const b of bodies) {
      if (l.ends.has(b.id)) continue
      const at = crossing(l.points, b.rect)
      if (at) found.push(overlap(l.id, undefined, b.id, partCrossed(b.parts, l.points), at))
    }
  }
  // 線どうしが同じ所を走る
  paths.forEach((a, i) => {
    for (const b of paths.slice(i + 1)) {
      const at = runTogether(a.points, b.points)
      if (at) found.push(overlap(a.id, undefined, b.id, undefined, at))
    }
  })
  // 線の文字の在る所が、形（両端の形も。両端の先祖は、線ごと中に在るので数えない）・ほかの線・ほかの線の文字の在る所にかぶる
  paths.forEach((l, i) => {
    for (const p of l.parts) {
      for (const b of bodies) {
        if (l.enclosing.has(b.id)) continue
        const at = intersect(p.rect, b.rect)
        if (at) found.push(overlap(l.id, p.part, b.id, partOver(b.parts, at), at))
      }
      paths.forEach((o, j) => {
        if (j === i) return
        const at = crossing(o.points, p.rect)
        if (at) found.push(overlap(l.id, p.part, o.id, undefined, at))
        // 文字の在る所どうしは、組の先の線から 1 度だけ
        for (const q of j > i ? o.parts : []) {
          const both = intersect(p.rect, q.rect)
          if (both) found.push(overlap(l.id, p.part, o.id, q.part, both))
        }
      })
    }
  })
  return found
}
