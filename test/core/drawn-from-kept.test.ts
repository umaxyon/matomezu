// 書き込みで新しく入った、形が描くのに使うページ（drawsFrom）の参照: 先が書庫に無ければ断る。前から在る切れた参照は断らない
import { expect, test } from "bun:test"
import { performIn, type World } from "../../web/src/core/perform-world"
import { NEST_BOX } from "../boxes"
import { drawingPage, testBook } from "../lineup"
import { actionCtx, libraryWith } from "../support"

const PLACE = "@matomezu/paper:item-place"
const SCRAP_BOX = "@matomezu/scrap:shape-scrap-box"

const scrapProps = (page: string) => ({ page, area: { x: 0, y: 0, w: 100, h: 100 }, scale: 1 })
const worldWith = (items: object[] = []): World => ({
  ...libraryWith([testBook("b1", "ブック", [drawingPage("p1", { title: "P", items } as never), drawingPage("p2")])]),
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
