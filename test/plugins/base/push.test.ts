import { expect, test } from "bun:test"
import { pagesOf } from "../../../web/src/core/book"
import { shapesOf } from "../../../web/src/core/placed"
import type { Book } from "../../../web/src/core/schema/book"
import { GAP, planPlace, pushFrom, pushShrinking, type Rect } from "../../../web/src/plugins/base/place/push"
import { captionWidthOf } from "../../../web/src/plugins/page-types/data/chart/areas"
import { CHART_MIN } from "../../../web/src/plugins/page-types/data/chart/chart"
import { type newStore, sizedStore } from "../../support"

const PAPER = { w: 1123, h: 794 } // A4 横
const rects = (o: Record<string, Rect>) => new Map(Object.entries(o))
const r = (x: number, y: number, w = 100, h = 60): Rect => ({ x, y, w, h })

test("横に育つと、右に並んだ箱を同じ向きに押し、押された箱がまた右の箱を押す。左の箱と、離れた箱は動かない", () => {
  const before = rects({ a: r(100, 100), b: r(220, 100), c: r(340, 100), left: r(0, 100, 90), far: r(800, 100) })
  const after = pushFrom(before, "a", r(100, 100, 200), PAPER)!
  expect(after.get("b")).toEqual(r(300 + GAP, 100))
  expect(after.get("c")).toEqual(r(300 + GAP + 100 + GAP, 100))
  expect(after.get("left")).toEqual(r(0, 100, 90))
  expect(after.get("far")).toEqual(r(800, 100))
})

test("縦に育つと、下の箱を下へ押す。横には動かさない", () => {
  const after = pushFrom(rects({ a: r(100, 100), b: r(130, 180) }), "a", r(100, 100, 100, 150), PAPER)!
  expect(after.get("b")).toEqual(r(130, 250 + GAP))
})

test("左の辺をつかんで左へ広げると、左の箱を左へ押す", () => {
  const after = pushFrom(rects({ a: r(300, 100), b: r(150, 100) }), "a", r(200, 100, 200), PAPER)!
  expect(after.get("b")).toEqual(r(200 - GAP - 100, 100))
})

test("斜めに離れた箱は、横と縦の両方で近づきすぎたときだけ、離れていた方の向きに押す", () => {
  const before = rects({ a: r(100, 100), b: r(260, 200) })
  expect(pushFrom(before, "a", r(100, 100, 150), PAPER)!.get("b")).toEqual(r(260, 200))
  expect(pushFrom(before, "a", r(100, 100, 200, 140), PAPER)!.get("b")).toEqual(r(300 + GAP, 200))
})

test("押した先が紙からはみ出すなら収まらない。前から近づきすぎていた組は押さない", () => {
  expect(pushFrom(rects({ a: r(800, 100), b: r(1000, 100) }), "a", r(800, 100, 250), PAPER)).toBeNull()
  const after = pushFrom(rects({ a: r(100, 100), b: r(150, 120) }), "a", r(100, 100, 120), PAPER)!
  expect(after.get("b")).toEqual(r(150, 120))
})

const ready = () => sizedStore()
const items = (store: ReturnType<typeof newStore>) => shapesOf(pagesOf(store.state.getState().books.b1 as Book)[0]!)
const at = (store: ReturnType<typeof newStore>, id: string) => items(store).find(i => i.id === id)!
const place = (store: ReturnType<typeof newStore>, x: number, y: number, w: number) =>
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x, y }, w, h: 64 },
    { page: "p1" },
  )
// キャプションの項目を持つ形（キャプションで広がる見本。base の captionProp）を置く
const placeData = (store: ReturnType<typeof newStore>, x: number, y: number, w: number) =>
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/data:shape-data", at: { x, y }, w, h: CHART_MIN.h },
    { page: "p1" },
  )

test("@matomezu/paper:item-resize で広げると隣の箱を押し、紙の端で詰まれば押した箱を縮めて収める。縮めても収まらなければ断って何も変えない", () => {
  const store = ready()
  place(store, 100, 100, 100)
  place(store, 220, 100, 100)
  const resize = (w: number) => store.actions.perform("@matomezu/paper:item-resize", { item: "n1", w }, { page: "p1" })
  expect(resize(200).ok).toBe(true)
  expect(at(store, "n2")).toMatchObject({ x: 300 + GAP, y: 100 })
  expect(resize(940).ok).toBe(true)
  expect(at(store, "n2")).toMatchObject({ x: 1040 + GAP, w: PAPER.w - 1040 - GAP })
  expect(resize(1000).ok).toBe(false)
  expect(at(store, "n1").w).toBe(940)
})

test("キャプションで広がるときも隣を押す。押した形が収まらなければ、広げずにキャプションだけ変える", () => {
  const store = ready()
  const D = CHART_MIN.w
  placeData(store, 100, 100, D)
  placeData(store, 100 + D + 20, 100, D)
  const update = (item: string, caption: string) =>
    store.actions.perform("@matomezu/paper:item-update", { item, props: { caption } }, { page: "p1" })
  const twenty = "あ".repeat(20)
  expect(update("n1", twenty).ok).toBe(true)
  expect(at(store, "n2").x).toBe(100 + captionWidthOf(twenty) + GAP)
  placeData(store, 1023 - D, 300, D)
  placeData(store, 100, 300, D)
  store.actions.perform("@matomezu/paper:item-resize", { item: "n3", x: 1123 - D }, { page: "p1" })
  store.actions.perform("@matomezu/paper:item-resize", { item: "n4", x: 1123 - D - GAP - D }, { page: "p1" })
  expect(update("n4", twenty).ok).toBe(true)
  expect(at(store, "n4")).toMatchObject({ w: D, props: { caption: twenty } })
})

test("置いた所に箱があれば、相手を右へ押し、駄目なら下へ押す。どちらも駄目なら置けない", () => {
  const after = planPlace(rects({ b: r(150, 100) }), "n", r(100, 100), PAPER)!
  expect(after.get("b")).toEqual(r(200 + GAP, 100))
  const right = rects({ b: r(1000, 100) })
  expect(planPlace(right, "n", r(960, 100), PAPER)!.get("b")).toEqual(r(1000, 160 + GAP))
  const corner = rects({ b: r(1000, 700) })
  expect(planPlace(corner, "n", r(960, 680), PAPER)).toBeNull()
})

const floor = (o: Record<string, { w: number; h: number }>) => new Map(Object.entries(o))

test("押した列が紙の端で詰まれば、押された箱だけを余裕（今の大きさ − 下限）に比例して縮める。押した箱は縮めない", () => {
  // a を 500 幅にすると、b・c を押して 400 はみ出す… の手前。b の余裕 200、c の余裕 100 で 60 足りない → b が 40、c が 20 縮む
  const before = rects({ a: r(0, 100), b: r(108, 100, 300), c: r(416, 100, 200) })
  const wide = r(0, 100, 433 + 200 - 300 + 400 - 8)
  const floors = floor({ a: { w: 100, h: 28 }, b: { w: 100, h: 28 }, c: { w: 100, h: 28 } })
  const paper = { w: 1040, h: 794 }
  const after = pushShrinking(before, new Map([["a", wide]]), paper, floors)!
  const b = after.get("b")!
  const c = after.get("c")!
  expect(after.get("a")).toEqual(wide)
  expect(c.x + c.w).toBeLessThanOrEqual(paper.w)
  expect(b.x).toBe(wide.w + GAP)
  expect(300 - b.w).toBeGreaterThan(200 - c.w) // 余裕の大きい b が多く縮む
  expect(b.w).toBeGreaterThanOrEqual(100)
  expect(c.w).toBeGreaterThanOrEqual(100)
})

test("列に入らない箱は縮めない。余裕が足りなければ収まらない", () => {
  const before = rects({ a: r(0, 100), b: r(108, 100, 300), d: r(500, 400, 300) })
  const floors = floor({ b: { w: 100, h: 28 }, d: { w: 100, h: 28 } })
  const after = pushShrinking(before, new Map([["a", r(0, 100, 900)]]), PAPER, floors)!
  expect(after.get("d")).toEqual(r(500, 400, 300))
  expect(after.get("b")!.w).toBe(PAPER.w - 900 - GAP)
  expect(pushShrinking(before, new Map([["a", r(0, 100, 1050)]]), PAPER, floors)).toBeNull()
})

test("縦も同じ: 下へ押した列が詰まれば高さを縮める（本文が切れる）", () => {
  const before = rects({ a: r(100, 100), b: r(100, 200, 100, 200) })
  const floors = floor({ b: { w: 100, h: 28 } })
  const after = pushShrinking(before, new Map([["a", r(100, 100, 100, 600)]]), PAPER, floors)!
  expect(after.get("b")).toEqual(r(100, 700 + GAP, 100, PAPER.h - 700 - GAP))
})

test("置いたときは、縮めずに右・下を試してから、縮めて右、縮めて下", () => {
  const before = rects({ b: r(1000, 100, 120), c: r(960, 700, 120, 80) })
  const floors = floor({ b: { w: 64, h: 28 }, c: { w: 64, h: 28 } })
  const after = planPlace(before, "n", r(960, 100), PAPER, floors)!
  expect(after.get("b")).toEqual(r(1000, 160 + GAP, 120))
  // 右へも下へも押せない: 右へ縮めて入るなら右（b の幅 55 は下限 40 以上）
  const full = rects({ b: r(1000, 100, 120), c: r(1000, 168, 120, 600) })
  const right = planPlace(full, "n", r(960, 100), PAPER, floor({ b: { w: 40, h: 28 }, c: { w: 40, h: 28 } }))!
  expect(right.get("b")).toEqual(r(1060 + GAP, 100, PAPER.w - 1060 - GAP))
  // 右へ縮めても入らなければ（下限 64）、縮めて下へ: b と c の高さが縮む
  const down = planPlace(full, "n", r(960, 100), PAPER, floor({ b: { w: 64, h: 28 }, c: { w: 64, h: 28 } }))!
  const [db, dc] = [down.get("b")!, down.get("c")!]
  expect(db).toMatchObject({ x: 1000, y: 160 + GAP, w: 120 })
  expect(db.h).toBeLessThan(60)
  expect(dc.y + dc.h).toBeLessThanOrEqual(PAPER.h)
})

// 組ごとの間隔: a と b の組だけ 32、ほかは 8
const pairGap = (a: string, b: string) => ([a, b].sort().join() === "a,b" ? 32 : GAP)

test("組ごとの間隔: 押すときは、その組の間隔を空ける（線でつながった組は広い）", () => {
  const before = rects({ a: r(100, 100), b: r(240, 100), c: r(380, 100) })
  const after = pushFrom(before, "a", r(100, 100, 150), PAPER, undefined, pairGap)!
  expect(after.get("b")).toEqual(r(250 + 32, 100))
  expect(after.get("c")).toEqual(r(250 + 32 + 100 + GAP, 100))
  // 置いたときも、組の間隔で押す
  const placed = planPlace(rects({ b: r(200, 100) }), "a", r(100, 100), PAPER, new Map(), pairGap)!
  expect(placed.get("b")).toEqual(r(200 + 32, 100))
})

test("前から紙の外にある箱は問わない: 関係ない箱を置く・広げる・押した列を縮めるのを断らない", () => {
  const out = r(1100, 600)
  const before = rects({ a: r(0, 100), b: r(108, 100, 300), out })
  const floors = floor({ b: { w: 100, h: 28 }, out: { w: 50, h: 28 } })
  expect(planPlace(before, "n", r(100, 400), PAPER)!.get("out")).toEqual(out)
  expect(pushFrom(before, "a", r(0, 100, 200), PAPER)!.get("out")).toEqual(out)
  const shrunk = pushFrom(before, "a", r(0, 100, 900), PAPER, floors)!
  expect(shrunk.get("b")!.w).toBe(PAPER.w - 900 - GAP)
  expect(shrunk.get("out")).toEqual(out)
})

test("紙の外にある箱があっても、紙の中の箱を押し出す・元が紙からはみ出すなら収まらない", () => {
  const before = rects({ a: r(800, 100), b: r(1000, 100), out: r(1100, 600) })
  expect(pushFrom(before, "a", r(800, 100, 250), PAPER)).toBeNull()
  expect(pushFrom(before, "a", r(800, 100, 250), PAPER, new Map())).toBeNull()
  expect(pushFrom(before, "out", r(1100, 600, 120), PAPER)).toBeNull()
  expect(pushFrom(before, "out", r(1100, 600, 120), PAPER, new Map())).toBeNull()
  expect(planPlace(before, "n", r(1100, 300), PAPER)).toBeNull()
})

test("前から紙の外にある箱を押すときは、さらに外へは出さない。直角の向きへ押すのと、縮めて収めるのはできる", () => {
  const before = rects({ a: r(900, 100), out: r(1040, 100) }) // out は右へ 17 はみ出している
  expect(pushFrom(before, "a", r(900, 100, 200), PAPER)).toBeNull()
  // 増えた分だけ縮めれば収まる（はみ出しの量は前と同じ）
  const shrunk = pushFrom(before, "a", r(900, 100, 150), PAPER, floor({ out: { w: 50, h: 28 } }))!.get("out")!
  expect(shrunk.x).toBe(1050 + GAP)
  expect(shrunk.x + shrunk.w).toBe(1140)
  // 置いた箱は、右へ押せないので下へ押す
  expect(planPlace(before, "n", r(1000, 80), PAPER)!.get("out")).toEqual(r(1040, 80 + 60 + GAP))
  // はみ出した向きと直角の向き（上）へは押せる
  const up = pushFrom(rects({ out: r(-20, 100), a: r(-20, 300) }), "a", r(0, 160, 100, 200), PAPER)
  expect(up!.get("out")).toEqual(r(-20, 160 - GAP - 60))
})

test("前から紙の外にある箱の大きさは、はみ出しの量が増えなければ変えられる。紙の中の箱は、はみ出す大きさにできない", () => {
  const before = rects({ out: r(1100, 600), a: r(1000, 700, 80, 40), in: r(1000, 100) }) // out は右へ 77 はみ出している
  for (const floors of [undefined, new Map()]) {
    expect(pushFrom(before, "out", r(1100, 600, 80), PAPER, floors)!.get("out")).toEqual(r(1100, 600, 80))
    // 縦に育つのは、紙の下の端まで
    expect(pushFrom(before, "out", r(1100, 600, 100, 194), PAPER, floors)!.get("out")).toEqual(r(1100, 600, 100, 194))
    expect(pushFrom(before, "out", r(1100, 600, 100, 195), PAPER, floors)).toBeNull()
    expect(pushFrom(before, "out", r(1100, 600, 101), PAPER, floors)).toBeNull()
    expect(pushFrom(before, "in", r(1000, 100, 124), PAPER, floors)).toBeNull()
  }
})

test("紙の外にはみ出した形も、はみ出しの量が増えない大きさと中身の変更はでき、増える変更は断る", () => {
  const first = ready()
  place(first, 100, 100, 200)
  const book = structuredClone(first.state.getState().books.b1) as Book
  shapesOf(pagesOf(book)[0]!).find(i => i.id === "n1")!.x = PAPER.w - 100
  const store = sizedStore({ books: [book] })
  const resize = (size: object) =>
    store.actions.perform("@matomezu/paper:item-resize", { item: "n1", ...size }, { page: "p1" }).ok
  expect(resize({ h: 100 })).toBe(true)
  expect(resize({ w: 180 })).toBe(true)
  expect(at(store, "n1")).toMatchObject({ x: PAPER.w - 100, w: 180, h: 100 })
  expect(resize({ w: 190 })).toBe(false)
  expect(resize({ h: PAPER.h })).toBe(false)
  const update = store.actions.perform(
    "@matomezu/paper:item-update",
    { item: "n1", props: { icon: "@matomezu/aws-icons:vpc" } },
    { page: "p1" },
  )
  expect(update).toMatchObject({ ok: true })
  expect(at(store, "n1")).toMatchObject({ x: PAPER.w - 100, w: 180, h: 100 })
})

test("紙の外に形があるページでも、離れた所に置け、紙の中の形を広げられる", () => {
  const first = ready()
  place(first, 100, 100, 100)
  place(first, 100, 600, 100)
  const book = structuredClone(first.state.getState().books.b1) as Book
  const outside = shapesOf(pagesOf(book)[0]!).find(i => i.id === "n2")!
  outside.x = PAPER.w - 20
  const store = sizedStore({ books: [book] })
  expect(at(store, "n2").x).toBe(PAPER.w - 20)
  expect(place(store, 400, 300, 100).ok).toBe(true)
  const resized = store.actions.perform("@matomezu/paper:item-resize", { item: "n1", w: 200 }, { page: "p1" })
  expect(resized.ok).toBe(true)
  expect(at(store, "n1").w).toBe(200)
  expect(at(store, "n2").x).toBe(PAPER.w - 20)
})
