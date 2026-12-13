// 書き込みで新しく入った、形が描くのに使うページ（drawsFrom）の参照: 先が書庫に無ければ断る。前から在る切れた参照は断らない
import { expect, test } from "bun:test"
import { withChanges } from "../../web/src/core/folders-changes"
import { performIn, type World } from "../../web/src/core/perform-world"
import { NEST_BOX } from "../boxes"
import { drawingPage, testBook } from "../lineup"
import { actionCtx, CORE_CATALOG, libraryWith } from "../support"

const PLACE = "@matomezu/paper:item-place"
const SCRAP_BOX = "@matomezu/scrap:shape-scrap-box"

const scrapProps = (page: string) => ({ page, area: { x: 0, y: 0, w: 100, h: 100 }, scale: 1 })
const worldWith = (items: object[] = []): World => ({
  ...libraryWith([
    testBook("b1", "ブック", [drawingPage("p1", { title: "P", items } as never), drawingPage("p2")]),
    testBook("b2", "ほかのブック", [drawingPage("p3")]),
  ]),
  settings: {},
  annotations: {},
  records: {},
  counters: {},
})
const placeScrap = (w: World, page: string) =>
  performIn(w, PLACE, { item: SCRAP_BOX, at: { x: 600, y: 300 }, props: scrapProps(page) }, { page: "p1" }, actionCtx())

test("書庫に在るページを指すスクラップの箱は置け、無いページを指す物は断る", () => {
  expect(placeScrap(worldWith(), "p2").ok).toBe(true)
  expect(placeScrap(worldWith(), "nope")).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining("which is not in the library"),
  })
})

test("前から無いページを指していた形があっても、ほかの書き込みは通る", () => {
  const w = worldWith([{ id: "s", item: SCRAP_BOX, x: 0, y: 0, w: 100, h: 100, props: scrapProps("gone") }])
  const done = performIn(w, PLACE, { item: NEST_BOX, at: { x: 600, y: 300 } }, { page: "p1" }, actionCtx())
  expect(done.ok).toBe(true)
})

test("ゴミ箱の中のページを指すスクラップの箱も置ける（書庫のどこかに在れば在る）", () => {
  const w = worldWith()
  const done = performIn(w, "@matomezu/base:entry-trash", { entry: "b2" }, undefined, actionCtx())
  if (!done.ok || !done.changes) throw new Error(JSON.stringify(done))
  const trashed: World = { ...w, ...withChanges(w, done.changes) }
  expect(placeScrap(trashed, "p3").ok).toBe(true)
})

// drawsFrom が投げる（壊れた）スクラップの箱の機能台帳
const throwingCatalog = () => {
  const def = CORE_CATALOG.items.get(SCRAP_BOX)!
  const broken = {
    ...def,
    drawsFrom: () => {
      throw new Error("broken")
    },
  }
  return { ...CORE_CATALOG, items: new Map([...CORE_CATALOG.items, [SCRAP_BOX, broken]]) }
}

test("書き込みのあとの物で drawsFrom が投げたら断る。前の物でも投げていたなら（前から壊れていた）通す", () => {
  const ctx = { ...actionCtx(), catalog: throwingCatalog() } as Parameters<typeof performIn>[4]
  const place = (w: World) =>
    performIn(w, PLACE, { item: SCRAP_BOX, at: { x: 600, y: 300 }, props: scrapProps("p2") }, { page: "p1" }, ctx)
  expect(place(worldWith())).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining("could not tell what it would point at"),
  })
  const w = worldWith([{ id: "s", item: SCRAP_BOX, x: 0, y: 0, props: scrapProps("p2") }])
  expect(performIn(w, PLACE, { item: NEST_BOX, at: { x: 600, y: 300 } }, { page: "p1" }, ctx).ok).toBe(true)
})
