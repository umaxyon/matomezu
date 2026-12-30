// 図面の整列（純粋な関数）。形の四角と、形どうしを結ぶ線のキャプションの大きさだけで動き、形の上下左右の並びを変えずに、位置の近い形を列と行にそろえ、
// 隣り合う形の間を空ける。親が同じ形どうし（ページの上の形どうし、入れ子の箱の中の子どうし）に使う。
//
// - 列: 横の位置の近い形（左の端・真ん中・右の端のどれかの差が、小さい方の形の幅の半分以内）で、上下に重ならない物をまとめ、その端にそろえる。
//   edge が "near" なら、元の差が一番小さい端に、"center" なら真ん中だけでそろえる。行も同じく、上・真ん中・下で
// - 間: 形の組ごとに、元の位置で離れている向き（両方の向きに離れていれば、離れている方が大きい向き）で、先の形の後ろに gap 以上空ける。
//   2 つを結ぶ線があれば、その線のキャプションの幅（上下の間なら高さ）に capPad を 2 つ足した幅以上。noWider なら、元の間より広くはしない
// - pack が偽なら元の位置から押すだけで詰めず、真なら間の制約の最小まで詰める。全体の左上は元の左上のまま
// - そろえた列や行が、ほかの形との並び（離れている向きでの前後）を変えるなら、その列や行はそろえない
//
//   alignShapes([{ id: "a", x: 0, y: 0, w: 80, h: 40 }, …], [{ from: "a", to: "b", w: 30, h: 16 }], { gap: 40, capPad: 12, edge: "near", pack: false })
//     → Map { "a" => { x, y }, … }（左上の位置）
import type { Point, Rect, Size } from "../../../plugin-api"
import { type Axis, apart, LEN } from "../../base"

export interface AlignShape extends Rect {
  id: string
}
// 形どうしを結ぶ線（キャプションの無い線は w・h が 0）
export interface AlignLink {
  from: string
  to: string
  w: number
  h: number
}
export interface AlignOptions {
  gap: number
  capPad: number
  noWider: boolean // 真なら、組の間は元の間より広げない
  edge: "near" | "center"
  pack: boolean
}

const other = (axis: Axis): Axis => (axis === "x" ? "y" : "x")
// 端の位置: 0 は左（上）、0.5 は真ん中、1 は右（下）
const EDGES = [0, 0.5, 1] as const
const at = (r: Rect, axis: Axis, edge: number) => r[axis] + r[LEN[axis]] * edge

// 列（axis が "x"）か行（"y"）: そろえる形と端
interface Line {
  ids: string[]
  edge: number
}

// 向き axis で、形をそろえる列（1 つの形だけの列は作らない）
function linesOf(shapes: readonly AlignShape[], axis: Axis, edges: readonly number[]): Line[] {
  const cross = other(axis)
  const lines: { members: AlignShape[]; edge: number }[] = []
  const sorted = [...shapes].sort((a, b) => at(a, axis, 0.5) - at(b, axis, 0.5))
  const used = new Set<string>()
  for (const s of sorted) {
    if (used.has(s.id)) continue
    let best: { members: AlignShape[]; edge: number; spread: number } | null = null
    for (const edge of edges) {
      const members = [s]
      // そろえた形の、端の位置の範囲と、一番小さい大きさ
      let lo = at(s, axis, edge),
        hi = lo,
        least = s[LEN[axis]]
      for (const t of sorted) {
        if (t === s || used.has(t.id)) continue
        const v = at(t, axis, edge)
        const next = { lo: Math.min(lo, v), hi: Math.max(hi, v), least: Math.min(least, t[LEN[axis]]) }
        if (next.hi - next.lo > next.least / 2) continue
        if (members.some(m => apart(m, t, cross) <= 0)) continue
        members.push(t)
        ;({ lo, hi, least } = next)
      }
      if (members.length < 2) continue
      const vals = members.map(m => at(m, axis, edge))
      const spread = Math.max(...vals) - Math.min(...vals)
      if (
        !best ||
        members.length > best.members.length ||
        (members.length === best.members.length && spread < best.spread)
      )
        best = { members, edge, spread }
    }
    if (!best) continue
    for (const m of best.members) used.add(m.id)
    lines.push({ members: best.members, edge: best.edge })
  }
  return lines.map(l => ({ ids: l.members.map(m => m.id), edge: l.edge }))
}

// 列 lines にそろえた四角（列の端の位置は、元の位置の平均）
function snapped(rects: ReadonlyMap<string, Rect>, lines: readonly Line[], axis: Axis): Map<string, Rect> {
  const out = new Map(rects)
  for (const l of lines) {
    const rs = l.ids.map(id => rects.get(id) as Rect)
    const to = rs.reduce((n, r) => n + at(r, axis, l.edge), 0) / rs.length
    for (const id of l.ids) {
      const r = rects.get(id) as Rect
      out.set(id, { ...r, [axis]: Math.round(to - r[LEN[axis]] * l.edge) })
    }
  }
  return out
}

// 形の組の前後: 元の位置で離れている向きと、先の形・後の形。重なっている組は入れない
interface Order {
  axis: Axis
  first: string
  next: string
}
function ordersOf(shapes: readonly AlignShape[]): Order[] {
  const out: Order[] = []
  shapes.forEach((a, i) => {
    for (const b of shapes.slice(i + 1)) {
      const dx = apart(a, b, "x")
      const dy = apart(a, b, "y")
      if (dx < 0 && dy < 0) continue
      const axis: Axis = dx >= dy ? "x" : "y"
      const [first, later] = a[axis] <= b[axis] ? [a, b] : [b, a]
      out.push({ axis, first: first.id, next: later.id })
    }
  })
  return out
}

// 前後 orders を守るよう、向き axis の位置を決める（列 lines はまとまって動く）。全体の端は start に。守れない列があれば null
function spaced(
  rects: ReadonlyMap<string, Rect>,
  orders: readonly Order[],
  lines: readonly Line[],
  axis: Axis,
  need: (o: Order) => number,
  pack: boolean,
  start: number,
): Map<string, Rect> | null {
  // 形ごとの列（列に入らない形は 1 つだけの列）
  const groupOf = new Map<string, number>()
  const groups: string[][] = lines.map(l => l.ids)
  groups.forEach((g, i) => {
    for (const id of g) groupOf.set(id, i)
  })
  for (const id of rects.keys())
    if (!groupOf.has(id)) {
      groupOf.set(id, groups.length)
      groups.push([id])
    }
  // 列の位置は列の最初の形の位置で表し、ほかの形はそれとの差で
  const head = groups.map(g => rects.get(g[0] as string) as Rect)
  const offset = (id: string) => (rects.get(id) as Rect)[axis] - (head[groupOf.get(id) as number] as Rect)[axis]
  // 列 d の位置の下限: 列 c の位置 + gap（列ごとの前の列と、その間）
  const before = groups.map(() => [] as { c: number; gap: number }[])
  for (const o of orders) {
    if (o.axis !== axis) continue
    const c = groupOf.get(o.first) as number
    const d = groupOf.get(o.next) as number
    if (c === d) return null
    const f = rects.get(o.first) as Rect
    // next の位置 ≥ first の位置 + first の大きさ + 間  を、列の位置で
    before[d]?.push({ c, gap: offset(o.first) + f[LEN[axis]] + need(o) - offset(o.next) })
  }
  // 前の列が先に決まる順に（輪になれば null）
  const pos: (number | null)[] = groups.map(() => null)
  const state = groups.map(() => 0) // 0 未、1 途中、2 済み
  const visit = (d: number): boolean => {
    if (state[d] === 2) return true
    if (state[d] === 1) return false
    state[d] = 1
    let p = pack ? start + Math.max(0, -Math.min(0, ...(groups[d] as string[]).map(offset))) : (head[d] as Rect)[axis]
    for (const { c, gap } of before[d] as { c: number; gap: number }[]) {
      if (!visit(c)) return false
      p = Math.max(p, (pos[c] as number) + gap)
    }
    pos[d] = p
    state[d] = 2
    return true
  }
  for (let d = 0; d < groups.length; d++) if (!visit(d)) return null
  const out = new Map<string, Rect>()
  for (const [id, r] of rects) {
    const g = groupOf.get(id) as number
    out.set(id, { ...r, [axis]: Math.round((pos[g] as number) + offset(id)) })
  }
  const shift = start - Math.min(...[...out.values()].map(r => r[axis]))
  for (const [id, r] of out) out.set(id, { ...r, [axis]: r[axis] + shift })
  return out
}

// 形 shapes を、線 links に合わせて並べ直した左上の位置（形が 1 つも無ければ空）
export function alignShapes(
  shapes: readonly AlignShape[],
  links: readonly AlignLink[],
  o: AlignOptions,
): Map<string, Point> {
  if (shapes.length === 0) return new Map()
  const rects = new Map<string, Rect>(shapes.map(s => [s.id, { x: s.x, y: s.y, w: s.w, h: s.h }]))
  const orders = ordersOf(shapes)
  const edges = o.edge === "center" ? [0.5] : EDGES
  // 組の間の幅: gap と、2 つを結ぶ線のキャプションの幅（高さ）と余白
  const captions = new Map<string, Map<string, Size>>() // 形 → つながる相手 → 2 つを結ぶ線のキャプションの、一番大きい幅と高さ（余白を含む）
  const widen = (from: string, to: string, l: AlignLink) => {
    const by = captions.get(from) ?? new Map<string, Size>()
    captions.set(from, by)
    const had = by.get(to) ?? { w: 0, h: 0 }
    by.set(to, { w: Math.max(had.w, l.w + o.capPad * 2), h: Math.max(had.h, l.h + o.capPad * 2) })
  }
  for (const l of links) {
    widen(l.from, l.to, l)
    widen(l.to, l.from, l)
  }
  const need = (r: Order): number => {
    const c = captions.get(r.first)?.get(r.next)
    return c ? Math.max(o.gap, r.axis === "x" ? c.w : c.h) : o.gap
  }
  const byId = new Map(shapes.map(s => [s.id, s]))
  const room = (r: Order) =>
    o.noWider
      ? Math.min(need(r), Math.max(0, apart(byId.get(r.first) as Rect, byId.get(r.next) as Rect, r.axis)))
      : need(r)
  const start = { x: Math.min(...shapes.map(s => s.x)), y: Math.min(...shapes.map(s => s.y)) }
  let placed: Map<string, Rect> = rects
  for (const axis of ["x", "y"] as const) {
    let lines = linesOf(shapes, axis, edges)
    // そろえた列が前後を変えるなら、その列を外して試し直す
    for (;;) {
      const snap = snapped(placed, lines, axis)
      const swapped = new Set<string>() // 前後が変わった組の形
      for (const r of orders) {
        if (r.axis !== axis || (snap.get(r.first) as Rect)[axis] <= (snap.get(r.next) as Rect)[axis]) continue
        swapped.add(r.first)
        swapped.add(r.next)
      }
      const broken = lines.findIndex(l => l.ids.some(id => swapped.has(id)))
      const next = broken < 0 ? spaced(snap, orders, lines, axis, room, o.pack, start[axis]) : null
      if (next) {
        placed = next
        break
      }
      if (lines.length === 0) break
      lines = lines.filter((_, i) => i !== (broken < 0 ? lines.length - 1 : broken))
    }
  }
  return new Map([...placed].map(([id, r]) => [id, { x: r.x, y: r.y }]))
}
