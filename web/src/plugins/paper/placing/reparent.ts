// 紙のページの形の付け替え（データを書き換えず、新しい値を返す）: ドラッグで形を離したときに入れる先と入れる所・付け替えたページ・ドラッグ中に薄くしない形
// （action の item-reparent と同じ決まり。ページの形は紙の中で、子の形は親の子の領域の中に入れる）
import {
  type CoreCatalog,
  connectorsOf,
  findShape,
  type ItemPage,
  NO_ITEM,
  PAGE_ITSELF,
  type Point,
  replaceShape,
  type ShapeOnPage,
  type ShapeParent,
  type Size,
  shapesOf,
  walkShapes,
} from "../../../plugin-api"
import {
  allRectsOf,
  CANNOT_PLACE,
  childOrigin,
  edgesFit,
  followConnectors,
  frameOf,
  gapOf,
  NO_FRAME,
  NO_SIZE,
  placeChild,
  placedSize,
  placeItem,
} from "../../base"
import { ancestorsOf, movedShapes } from "./crowd"
import { boxOf, stepToward } from "./items"
import { edgeLines, MAX_STEPS, nearestOf, stepsToward } from "./spots"

// 付け替えで形 item を、紙の上の where へ移して形 parent の中へ入れた（null はページへ出した）ページ。入れられなければ CANNOT_PLACE
// （action の item-reparent と同じ決まり。抜いて、親の子の領域の左上より左や上なら寄せて入れる）
export function reparentedAt(
  catalog: CoreCatalog,
  page: ItemPage,
  item: string,
  parent: ShapeParent,
  where: Point,
): ItemPage | typeof CANNOT_PLACE {
  const found = findShape(page, item)
  const out = replaceShape(page, item, () => NO_ITEM)
  if (found === NO_ITEM || out === NO_ITEM || found.parent === parent) return CANNOT_PLACE
  if (parent === PAGE_ITSELF) return placeItem(catalog, out, { ...found.shape, ...where })
  const into = findShape(out, parent)
  if (into === NO_ITEM) return CANNOT_PLACE
  return placeChild(catalog, out, into.shape.id, found.shape, {
    x: where.x - into.at.x,
    y: where.y - into.at.y,
  })
}

// 同じ親の形を先に全部抜き、全体の左上を基準に置き直す。線の両端に必要な間隔も保つ。
export function prepareReparent(catalog: CoreCatalog, page: ItemPage, ids: readonly string[], parent: ShapeParent) {
  const chosen = new Set(ids)
  const roots = walkShapes(page).filter(s => chosen.has(s.shape.id))
  const first = roots[0]
  if (
    !first ||
    roots.length !== ids.length ||
    first.parent === parent ||
    roots.some(s => s.parent !== first.parent || s.shape.edgeAttachment)
  )
    return null
  const shapes = roots.map(s => ({ ...s.shape, ...s.at }))
  const box = boxOf(catalog, shapes)
  if (!box) return null
  let out: ItemPage = { ...page, items: shapesOf(page) }
  for (const id of ids) {
    const removed = replaceShape(out, id, () => NO_ITEM)
    if (removed === NO_ITEM) return null
    out = removed
  }
  const into = parent === PAGE_ITSELF ? NO_ITEM : findShape(out, parent)
  if (parent !== PAGE_ITSELF && (into === NO_ITEM || !nests(catalog, into.shape.item))) return null
  const base = into === NO_ITEM ? { x: 0, y: 0 } : into.at
  const origin = into === NO_ITEM ? base : childOrigin(catalog, into.shape)
  const at = (point: Point): ItemPage | typeof CANNOT_PLACE => {
    const by = {
      x: Math.max(point.x, base.x + origin.x) - box.origin.x,
      y: Math.max(point.y, base.y + origin.y) - box.origin.y,
    }
    const lines = connectorsOf(followConnectors(catalog, page, new Map(ids.map(id => [id, by]))))
    let next = out
    for (const shape of shapes) {
      const to = { x: shape.x + by.x - base.x, y: shape.y + by.y - base.y }
      // 途中の整えで片端の無い線が外れても、次の配置の間隔を決める前に戻す
      const withLines: ItemPage = { ...next, items: [...shapesOf(next), ...lines] }
      const placed =
        parent === PAGE_ITSELF
          ? placeItem(catalog, withLines, { ...shape, ...to })
          : placeChild(catalog, withLines, parent, shape, to)
      if (placed === CANNOT_PLACE) return CANNOT_PLACE
      next = placed
    }
    // 後から置いた形が先に置いた形を押してしまった候補は使わない
    for (const shape of shapes) {
      const now = findShape(next, shape.id)
      if (now === NO_ITEM || Math.abs(now.at.x - shape.x - by.x) > 1e-6 || Math.abs(now.at.y - shape.y - by.y) > 1e-6)
        return CANNOT_PLACE
    }
    return edgesFit(catalog, next) ? next : CANNOT_PLACE
  }
  return { ...box, ids, first: first.shape.id, at }
}

type Group = NonNullable<ReturnType<typeof prepareReparent>>

// 入れる先の上でドラッグを離したとき、入れる所 at（紙の上）に入れられなければ、入れる先の子の領域の左上（ページなら今の位置）へ 1px ずつ寄せて、
// 最初に入れられる at。無ければ null
export function nearestReparent(
  catalog: CoreCatalog,
  page: ItemPage,
  selection: string | Group,
  parent: ShapeParent,
  at: Point,
): Point | null {
  const item = typeof selection === "string" ? selection : selection.first
  const found = findShape(page, item)
  const into = parent !== PAGE_ITSELF ? findShape(page, parent) : NO_ITEM
  if (found === NO_ITEM) return null
  const target =
    into !== NO_ITEM
      ? { x: into.at.x + childOrigin(catalog, into.shape).x, y: into.at.y + childOrigin(catalog, into.shape).y }
      : typeof selection === "string"
        ? found.at
        : selection.origin
  return stepToward(
    at,
    target,
    p =>
      (typeof selection === "string" ? reparentedAt(catalog, page, item, parent, p) : selection.at(p)) !== CANNOT_PLACE,
  )
}

// 入れる先の上でドラッグを離したとき、入れる at（紙の上）。離した所 at で押す形が無ければ、そこ。あれば、押す形より離した形の真ん中が右なら右、
// 左なら左へ、同じ高さのまま 1px ずつ（MAX_STEPS 歩まで）寄せて、ほかの形を押さずに入れられる最初の所と、上下にもずらした所（calmAround）のうち、
// 離した所に近い方。どちらも無ければ、その向きの所のうち、押す形の数、押す量の順に少ない所（足りなくても詰めて、押す量を減らす）。どこにも入れられなければ null。
// 左の端は入れる先の子の領域の左端（ページなら紙の左端）、右の端は入れる先の右端（ページなら紙の右端）まで入る所
export function leastPushReparent(
  catalog: CoreCatalog,
  page: ItemPage,
  selection: string | Group,
  parent: ShapeParent,
  at: Point,
): Point | null {
  const item = typeof selection === "string" ? selection : selection.first
  const found = findShape(page, item)
  const into = parent !== PAGE_ITSELF ? findShape(page, parent) : NO_ITEM
  const size =
    typeof selection !== "string" ? selection.size : found !== NO_ITEM ? placedSize(catalog, found.shape) : NO_SIZE
  if (found === NO_ITEM || size === NO_SIZE || (parent !== PAGE_ITSELF && into === NO_ITEM)) return null
  const outer = into !== NO_ITEM ? placedSize(catalog, into.shape) : NO_SIZE
  const paper = frameOf(catalog, page, PAGE_ITSELF)
  const left = Math.min(into !== NO_ITEM ? into.at.x + childOrigin(catalog, into.shape).x : 0, at.x)
  const edge =
    into !== NO_ITEM ? into.at.x + (outer !== NO_SIZE ? outer.w : 0) : paper !== NO_FRAME ? paper.paper.w : at.x
  const right = Math.max(at.x, Math.min(edge - size.w, at.x + MAX_STEPS))
  const free = subtreeOf(page, typeof selection === "string" ? selection : selection.ids)
  const grows = new Set([
    ...ancestorsOf(page, item),
    ...(into !== NO_ITEM ? [into.shape.id, ...ancestorsOf(page, into.shape.id)] : []),
  ])
  // 点ごとの、入れたページと押した形（同じ点を何度も試すので、とっておく）
  const tried = new Map<string, { next: ItemPage; moved: readonly string[] } | null>()
  const tryAt = (p: Point) => {
    const key = `${p.x},${p.y}`
    if (!tried.has(key)) {
      const next = typeof selection === "string" ? reparentedAt(catalog, page, item, parent, p) : selection.at(p)
      tried.set(key, next === CANNOT_PLACE ? null : { next, moved: movedShapes(catalog, page, next, free, grows) })
    }
    return tried.get(key) ?? null
  }
  const here = tryAt(at)
  if (here?.moved.length === 0) return at
  // 押す形の真ん中と、離した形の真ん中を比べて、探す向き（押す形のうち、離した形と縦の範囲が重なる、横に並ぶ形で比べる。無ければ押す形の全部）
  const rects = allRectsOf(catalog, page)
  const pushed = (here?.moved ?? []).flatMap(id => rects.get(id) ?? [])
  const beside = pushed.filter(r => r.y < at.y + size.h && at.y < r.y + r.h)
  const hit = beside.length > 0 ? beside : pushed
  const hitMiddle = hit.length > 0 ? hit.reduce((n, r) => n + r.x + r.w / 2, 0) / hit.length : at.x + size.w / 2
  const toRight = at.x + size.w / 2 >= hitMiddle
  const tries = stepsToward(at, { x: toRight ? right : left, y: at.y })
  // 同じ高さの所と、上下にずらした所のうち、離した所に近い方
  const calm = tries.find(p => tryAt(p)?.moved.length === 0)
  const around = calmAround(catalog, page, item, parent, at, size, toRight, tryAt)
  const far = (p: Point) => Math.hypot(p.x - at.x, p.y - at.y)
  const near = [calm, around].filter(p => p !== undefined && p !== null).sort((a, b) => far(a) - far(b))[0]
  if (near) return near
  // 押す形の数・押す量の和が小さい順、同じなら離した所に近い順
  const scored = tries.flatMap(p => {
    const done = tryAt(p)
    if (!done) return []
    const after = allRectsOf(catalog, done.next)
    const amount = done.moved.reduce((n, id) => {
      const r = rects.get(id)
      const q = after.get(id)
      return n + (r && q ? Math.abs(q.x - r.x) + Math.abs(q.y - r.y) : 0)
    }, 0)
    return [{ at: p, count: done.moved.length, amount: Math.round(amount), far: Math.abs(p.x - at.x) }]
  })
  scored.sort((a, b) => a.count - b.count || a.amount - b.amount || a.far - b.far)
  return scored[0]?.at ?? null
}

// 上下にもずらして探す、押さずに入れる所: 入れる先の兄弟の辺に沿う（右・左の辺の外、上・下の辺の外）x と y の組のうち、
// 離した所 at の右（toRight）か左の側で、ほかの形を押さず、入れる先が at に入れたときより育たない、at にいちばん近い所。無ければ null
function calmAround(
  catalog: CoreCatalog,
  page: ItemPage,
  item: string,
  parent: ShapeParent,
  at: Point,
  size: Size,
  toRight: boolean,
  tryAt: (p: Point) => { next: ItemPage; moved: readonly string[] } | null,
): Point | null {
  const frame = frameOf(catalog, page, parent)
  if (frame === NO_FRAME) return null
  const into = parent !== PAGE_ITSELF ? findShape(page, parent) : NO_ITEM
  const base = into !== NO_ITEM ? into.at : { x: 0, y: 0 }
  const origin = { x: base.x + frame.origin.x, y: base.y + frame.origin.y }
  const gap = gapOf(catalog, page)
  const lines = edgeLines(
    [...frame.rects].filter(([id]) => id !== item),
    size,
    o => gap(item, o),
    origin,
  )
  const sizeAt = (p: Point): Size | null => {
    const done = into !== NO_ITEM ? tryAt(p) : null
    const grown = done && into !== NO_ITEM ? findShape(done.next, into.shape.id) : NO_ITEM
    const s = grown !== NO_ITEM ? placedSize(catalog, grown.shape) : NO_SIZE
    return s !== NO_SIZE ? s : null
  }
  const limit = sizeAt(at)
  const xs = [at.x, origin.x, ...lines.xs].filter(x => x >= origin.x && (toRight ? x >= at.x : x <= at.x))
  const ys = [at.y, origin.y, ...lines.ys].filter(y => y >= origin.y)
  return nearestOf(xs, ys, at, p => {
    if (tryAt(p)?.moved.length !== 0) return false
    if (!limit) return true
    const s = sizeAt(p)
    return s !== null && s.w <= limit.w && s.h <= limit.h
  })
}

// 形 id と、その子孫の id
export function subtreeOf(page: ItemPage, ids: string | readonly string[]): Set<string> {
  const own = new Set(typeof ids === "string" ? [ids] : ids)
  for (const { shape, parent } of walkShapes(page)) if (parent !== PAGE_ITSELF && own.has(parent)) own.add(shape.id)
  return own
}

// 紙の上の点 at の下で一番内側の形のうち、accept が通す物（子の形も）。無ければ null
export function innermostAt(
  catalog: CoreCatalog,
  page: ItemPage,
  at: Point,
  accept: (shape: ShapeOnPage) => boolean = () => true,
): ShapeOnPage | null {
  let found: ShapeOnPage | null = null
  for (const s of walkShapes(page)) {
    const size = accept(s) ? placedSize(catalog, s.shape) : NO_SIZE
    if (size !== NO_SIZE && at.x >= s.at.x && at.y >= s.at.y && at.x < s.at.x + size.w && at.y < s.at.y + size.h)
      found = s
  }
  return found
}

export const nests = (catalog: CoreCatalog, item: string) =>
  catalog.items.get(item)?.capabilities.includes("nests") === true

// ドラッグで形 id を落とす先: 紙の上の点 at の下で一番内側の、子を持てる形の id（id と、その子孫は除く）。無ければ null（ページ）
export function dropTarget(
  catalog: CoreCatalog,
  page: ItemPage,
  ids: string | readonly string[],
  at: Point,
): string | null {
  const own = subtreeOf(page, ids)
  return innermostAt(catalog, page, at, s => !own.has(s.shape.id) && nests(catalog, s.shape.item))?.shape.id ?? null
}

// 入れずに、今の親の中で動かす（reparentTarget）
export const STAY: unique symbol = Symbol("stay")

// ドラッグで形 id を、紙の上の点 at で離したときに入れる先（dropTarget。ページなら PAGE_ITSELF）。今の親と同じ・無い形なら STAY
export function reparentTarget(
  catalog: CoreCatalog,
  page: ItemPage,
  ids: string | readonly string[],
  at: Point,
): ShapeParent | typeof STAY {
  const id = typeof ids === "string" ? ids : ids[0]
  if (!id) return STAY
  const found = findShape(page, id)
  if (found !== NO_ITEM && found.shape.edgeAttachment) return STAY
  const under = dropTarget(catalog, page, ids, at) ?? PAGE_ITSELF
  return found !== NO_ITEM && under !== found.parent ? under : STAY
}

// ドラッグ中の見た目で、薄くしない形と、手前に出す形（動かしている形 dragged の祖先）。
// 薄くしないのは、入る先とその祖先（入る先は、ドラッグで離すと入れる先 dropInto、それが STAY なら置こうとしている間の入る先 placingInto。ページなら無し）
export function dragHolders(
  page: ItemPage,
  dropInto: ShapeParent | typeof STAY,
  placingInto: ShapeParent,
  dragged: readonly string[],
): { holding: ReadonlySet<string>; lifting: ReadonlySet<string> } {
  const into = dropInto !== STAY ? dropInto : placingInto
  return {
    holding: new Set(into !== PAGE_ITSELF ? [into, ...ancestorsOf(page, into)] : []),
    lifting: new Set(dragged.flatMap(id => ancestorsOf(page, id))),
  }
}
