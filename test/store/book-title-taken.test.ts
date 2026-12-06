// ブックが対象・ページが対象のアクションで、ブックの並びかバインダの中の名前が重なれば、断りの種類 title-taken で断る
import { expect, test } from "bun:test"
import { TITLE_TAKEN } from "../../web/src/core/entry-titles"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { newStore, worldRows } from "../support"

const taken = { ok: false, reason: "refused", kind: TITLE_TAKEN }

function ready() {
  const store = newStore()
  const book = testBook("b1", "本", [
    drawingPage("p1", { title: "表紙" }),
    drawingPage("p2", { title: "中" }),
    testBinder("f1", "発表", SLIDE, testPage(SLIDE, "s1", { title: "一" }), testPage(SLIDE, "s2", { title: "二" })),
  ])
  store.receive({ ...worldRows([book]), settings: {} }, [])
  return store
}

test("ブックの並びで名前が重なるページの名前の変更は、title-taken で断る", () => {
  const store = ready()
  expect(store.actions.perform("@matomezu/base:page-update", { title: "表紙" }, { page: "p2" })).toMatchObject(taken)
  expect(store.actions.perform("@matomezu/base:page-update", { title: "発表" }, { page: "p2" })).toMatchObject(taken)
  expect(store.state.getState().pages.p2?.title).toBe("中")
})

test("バインダの中で名前が重なるページの名前の変更は、title-taken で断る。ほかの入れ物の名前とは重なってよい", () => {
  const store = ready()
  expect(store.actions.perform("@matomezu/base:page-update", { title: "一" }, { page: "s2" })).toMatchObject(taken)
  expect(store.actions.perform("@matomezu/base:page-update", { title: "表紙" }, { page: "s2" }).ok).toBe(true)
})

test("名前が重なる名前で、バインダの名前を変える・バインダとページを複製するのは、title-taken で断る", () => {
  const store = ready()
  const on = { book: "b1" }
  expect(store.actions.perform("@matomezu/base:binder-update", { binder: "f1", title: "中" }, on)).toMatchObject(taken)
  expect(store.actions.perform("@matomezu/base:binder-duplicate", { binder: "f1", title: "表紙" }, on)).toMatchObject(
    taken,
  )
  expect(store.actions.perform("@matomezu/base:page-duplicate", { page: "p1", title: "中" }, on)).toMatchObject(taken)
  expect(store.actions.perform("@matomezu/base:page-duplicate", { page: "s1", title: "二" }, on)).toMatchObject(taken)
})

test("ブックの外のバインダの中で名前が重なるページの名前の変更も、title-taken で断る", () => {
  const store = newStore()
  const books = Object.values(store.state.getState().books)
  const n1 = testBinder(
    "n1",
    "外",
    SLIDE,
    testPage(SLIDE, "t1", { title: "一" }),
    testPage(SLIDE, "t2", { title: "二" }),
  )
  store.receive({ ...worldRows(books, [n1]), settings: {} }, [])
  expect(store.actions.perform("@matomezu/base:page-update", { title: "一" }, { page: "t2" })).toMatchObject(taken)
})
