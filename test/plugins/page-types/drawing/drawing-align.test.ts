// 図面の自動で整列（drawing/align.ts の alignShapes と、それを使う page-align）
import { expect, test } from "bun:test"
import type { ConnectorItemDef } from "../../../../web/src/core/def/item"
import { connectorsOf, findShape, NO_ITEM, walkShapes } from "../../../../web/src/core/placed"
import type { Rect } from "../../../../web/src/plugin-api"
import { allRectsOf, rectsOf } from "../../../../web/src/plugins/base"
import { PAGE_ALIGN } from "../../../../web/src/plugins/page-types/drawing/actions"
import { alignShapes } from "../../../../web/src/plugins/page-types/drawing/align"
import { DRAWING, testPage } from "../../../lineup"
import { CORE_CATALOG } from "../../../support"

const BOX = "@matomezu/shape:shape-rounded"
const NEST = "@matomezu/box:shape-nest-box"
const LINE = "@matomezu/line:connector-line"
const shape = (id: string, x: number, y: number, w = 120, h = 56) => ({
  id,
  item: BOX,
  x,
  y,
  w,
  h,
  props: { caption: id },
})
const line = (from: string, to: string, props: object = {}) => ({ id: `${from}-${to}`, item: LINE, from, to, props })
const OPTIONS = { gap: 40, capPad: 12, noWider: false, edge: "near", pack: false } as const

// 元の a と b が離れている向きで、a が先なら、並べたあとも a が先で離れている
const keepsOrder = (a: Rect, b: Rect, a2: Rect, b2: Rect) => {
  if (a.x + a.w <= b.x) expect(a2.x + a2.w).toBeLessThanOrEqual(b2.x)
  if (a.y + a.h <= b.y) expect(a2.y + a2.h).toBeLessThanOrEqual(b2.y)
}
const align = (page: object, args: object = {}) => {
  const done = PAGE_ALIGN.run(page as never, args as never, { catalog: CORE_CATALOG } as never) as unknown as {
    next?: never
    declined?: string
  }
  return done
}

test("近い位置の形は列と行にそろい、並びは変わらず、隣り合う形の間は gap 以上になる", () => {
  const shapes = [
    { id: "a", x: 10, y: 10, w: 100, h: 40 },
    { id: "b", x: 130, y: 18, w: 100, h: 40 },
    { id: "c", x: 22, y: 90, w: 80, h: 40 },
    { id: "d", x: 140, y: 85, w: 100, h: 60 },
  ]
  const at = alignShapes(shapes, [], OPTIONS)
  const r = new Map(shapes.map(s => [s.id, { ...s, ...at.get(s.id) }]))
  const get = (id: string) => r.get(id) as Rect
  // a と c は真ん中、b と d は左の端でそろう（元の差が一番小さい端）。a と b、c と d は上の端で
  expect(get("a").x + get("a").w / 2).toBe(get("c").x + get("c").w / 2)
  expect(get("b").x).toBe(get("d").x)
  expect(get("a").y).toBe(get("b").y)
  expect(get("c").y).toBe(get("d").y)
  expect(get("b").x - (get("a").x + get("a").w)).toBeGreaterThanOrEqual(40)
  expect(get("c").y - (get("a").y + get("a").h)).toBeGreaterThanOrEqual(40)
  for (const s of shapes) for (const t of shapes) keepsOrder(s, t, get(s.id), get(t.id))
  // 全体の左上は元のまま
  expect(Math.min(...[...r.values()].map(q => q.x))).toBe(10)
  expect(Math.min(...[...r.values()].map(q => q.y))).toBe(10)
})

test("2 つを結ぶ線のキャプションの幅と余白が入るまで、間を空ける。edge が center なら真ん中でそろえる", () => {
  const shapes = [
    { id: "a", x: 0, y: 0, w: 100, h: 40 },
    { id: "b", x: 140, y: 10, w: 100, h: 60 },
  ]
  const at = alignShapes(shapes, [{ from: "a", to: "b", w: 90, h: 16 }], { ...OPTIONS, edge: "center" })
  expect(at.get("b")?.x).toBe(100 + 90 + 24)
  expect((at.get("a")?.y ?? 0) + 20).toBe((at.get("b")?.y ?? 0) + 30)
})

test("pack なら詰め、noWider なら元の間より広げない", () => {
  const shapes = [
    { id: "a", x: 0, y: 0, w: 100, h: 40 },
    { id: "b", x: 300, y: 0, w: 100, h: 40 },
    { id: "c", x: 420, y: 0, w: 100, h: 40 },
  ]
  expect(alignShapes(shapes, [], OPTIONS).get("b")?.x).toBe(300)
  expect(alignShapes(shapes, [], { ...OPTIONS, pack: true }).get("b")?.x).toBe(140)
  const tight = alignShapes(shapes, [{ from: "b", to: "c", w: 80, h: 16 }], { ...OPTIONS, noWider: true })
  expect(tight.get("c")?.x).toBe(420)
})

test("ページを整列すると、並びは変わらず、2 回目は動かない。入れ子の箱の中の子もそろう", () => {
  const page = testPage(DRAWING, "p", {
    title: "p",
    items: [
      shape("a", 40, 40),
      shape("b", 220, 50),
      {
        id: "n",
        item: NEST,
        x: 40,
        y: 200,
        w: 400,
        h: 200,
        props: { blocks: [{ id: "h", kind: "heading", text: "n" }] },
        shapes: [shape("c", 20, 60), shape("d", 180, 70)],
      },
      line("a", "b", { caption: "とても長いキャプション" }),
      line("c", "d"),
    ],
  } as never) as never
  const once = align(page)
  expect(once.next).toBeDefined()
  const before = allRectsOf(CORE_CATALOG, page)
  const after = allRectsOf(CORE_CATALOG, once.next as never)
  for (const [id, r] of before)
    for (const [jd, q] of before) {
      if (findShape(page, id) === NO_ITEM) continue
      const same =
        walkShapes(page).find(s => s.shape.id === id)?.parent === walkShapes(page).find(s => s.shape.id === jd)?.parent
      if (same) keepsOrder(r, q, after.get(id) as Rect, after.get(jd) as Rect)
    }
  const c = after.get("c") as Rect
  const d = after.get("d") as Rect
  expect(c.y + c.h / 2).toBe(d.y + d.h / 2)
  const a = after.get("a") as Rect
  const b = after.get("b") as Rect
  expect(a.y + a.h / 2).toBe(b.y + b.h / 2)
  expect(b.x - (a.x + a.w)).toBeGreaterThan(100)
  const twice = align(once.next as never)
  expect(rectsOf(CORE_CATALOG, twice.next as never)).toEqual(rectsOf(CORE_CATALOG, once.next as never))
})

test("手で直した途中の区間は外し、線の端の固定は既定で残し、unpinEnds なら外す", () => {
  const page = testPage(DRAWING, "p", {
    title: "p",
    items: [shape("a", 40, 40), shape("b", 300, 60), line("a", "b", { exitAt: 0.3, enterAt: 0.8, via: [200] })],
  } as never) as never
  const props = (p: never) => connectorsOf(p)[0]?.props as { exitAt?: number; via?: number[] }
  const kept = props(align(page).next as never)
  expect(kept.exitAt).toBe(0.3)
  expect(kept.via).toBeUndefined()
  expect(props(align(page, { unpinEnds: true }).next as never).exitAt).toBeUndefined()
})

test("紙に収まらなければ断り、可変ページなら紙の外へ広げる", () => {
  // 横に 7 つ。間を 40 空けると A4 の横（1123）を超え、詰めても 24 以上空けると超える
  const items = Array.from({ length: 7 }, (_, i) => shape(`s${i}`, 16 + i * 150, 40, 140, 56))
  const lines = items.slice(1).map((s, i) => line(`s${i}`, s.id))
  const page = testPage(DRAWING, "p", { title: "p", items: [...items, ...lines] } as never) as never
  const done = align(page)
  // 元の間（10）より広げない並べ方で収まる
  expect(done.next).toBeDefined()
  const wide = Array.from({ length: 7 }, (_, i) => shape(`s${i}`, 16 + i * 160, 40, 160, 56))
  const over = testPage(DRAWING, "p", { title: "p", items: wide } as never) as never
  expect(align(over).declined).toBeDefined()
  const grows = testPage(DRAWING, "p", { title: "p", grows: "right-down", items: wide } as never) as never
  expect(align(grows).next).toBeDefined()
})

// 線の外枠と通り道を求めた回数を数える台帳
function countingCatalog() {
  const count = { bounds: 0, paths: 0 }
  const def = CORE_CATALOG.items.get(LINE) as ConnectorItemDef
  const counted = {
    ...def,
    bounds: (...a: Parameters<NonNullable<ConnectorItemDef["bounds"]>>) => {
      count.bounds++
      return def.bounds?.(...a) ?? null
    },
    drawnPathsOf: (...a: Parameters<NonNullable<ConnectorItemDef["drawnPathsOf"]>>) => {
      count.paths++
      return def.drawnPathsOf?.(...a) ?? []
    },
  } as ConnectorItemDef
  return { count, catalog: { ...CORE_CATALOG, items: new Map(CORE_CATALOG.items).set(LINE, counted) } }
}
const alignWith = (catalog: object, items: object[]) =>
  PAGE_ALIGN.run(
    testPage(DRAWING, "p", { title: "p", items } as never) as never,
    {} as never,
    { catalog } as never,
  ) as {
    next?: unknown
    declined?: string
  }

test("線の道筋を求めるのは、答えを変えうるときだけ（線の多い図で常駐の時間切れにならないように）", () => {
  // 形だけで紙に入らなければ、線を引かずに断る
  const over = countingCatalog()
  const wide = Array.from({ length: 7 }, (_, i) => shape(`s${i}`, 16 + i * 160, 40, 160, 56))
  expect(alignWith(over.catalog, [...wide, line("s0", "s1")]).declined).toBeDefined()
  expect(over.count).toEqual({ bounds: 0, paths: 0 })
  // 初めの並べ方にかぶりも交わりも無ければ、ほかの並べ方の線は引かない。キャプションが無ければ、元の並びの線も引かない
  const plain = countingCatalog()
  const row = [shape("a", 40, 40), shape("b", 260, 48), shape("c", 480, 40)]
  expect(alignWith(plain.catalog, [...row, line("a", "b"), line("b", "c")]).next).toBeDefined()
  expect(plain.count).toEqual({ bounds: 1, paths: 1 })
  // キャプションがあれば、その大きさを見るために元の並びの線も引く
  const named = countingCatalog()
  expect(alignWith(named.catalog, [...row, line("a", "b", { caption: "はい" }), line("b", "c")]).next).toBeDefined()
  expect(named.count).toEqual({ bounds: 1, paths: 2 })
})

test("縁に付けた形のあるページは、紙の中へずらしたあとの並びで比べる（縁の形は紙の端を見て置き直すので、ずらす前とは線の通り方が違う）", () => {
  const nest = (n: number, x: number, y: number, w: number, h: number, side: string, ratio: number) => ({
    id: `n${n}`,
    item: NEST,
    x,
    y,
    w,
    h,
    props: { icon: "aws-vpc" },
    blocks: [{ id: `b${n}`, text: "heading text" }],
    shapes: [{ ...shape(`e${n}`, 0, 0, 60, 30), props: { caption: "e" }, edgeAttachment: { side, ratio } }],
  })
  const items = [
    shape("s0", 783, -12, 111, 75),
    shape("s1", 473, -18, 108, 70),
    shape("s2", 302, 255, 125, 54),
    nest(0, 1090, 30, 162, 119, "top", 0.75),
    nest(1, 900, 10, 185, 116, "left", 0.25),
    line("e0", "s0"),
    line("e1", "s2"),
    line("s2", "s0"),
    line("s1", "s2"),
  ]
  const { next } = align(testPage(DRAWING, "p", { title: "p", items } as never) as never)
  const placed = (next as unknown as { items: { id: string; x?: number; y?: number }[] }).items
  expect(placed.filter(i => i.x !== undefined).map(i => [i.id, i.x, i.y])).toEqual([
    ["s0", 569, 28],
    ["s1", 259, 28],
    ["s2", 88, 290],
    ["n0", 945, 65],
    ["n1", 720, 28],
  ])
})
