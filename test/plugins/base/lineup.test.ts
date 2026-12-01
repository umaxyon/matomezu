// ブックの並びを変える（base の utils/lineup.ts）: ページ・バインダを足す・並べ替える

import { describe, expect, test } from "bun:test"
import { findPage, lineupOf, NO_BINDER, pagesOf } from "../../../web/src/core/book"
import { addBinder, addPage, moveEntry } from "../../../web/src/plugins/base/utils/lineup"
import { DRAWING, drawingPage, MARKDOWN, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { sequence } from "../../support"

const book = testBook("b1", "ブック", [
  drawingPage("p1"),
  drawingPage("p3", { title: "ページ 3", paper: "@matomezu/base:a3", orientation: "portrait" }),
])

test("足すページの id は、newId の値そのまま（uuid）で振られる。足す側は id を決められない", () => {
  const ids = ["p-2a"]
  const added = addPage(
    book,
    { kind: "page", type: DRAWING, title: "表紙", paper: "@matomezu/base:a5", orientation: "portrait" },
    {},
    () => ids.shift()!,
  )
  if (added === NO_BINDER) throw new Error("no binder")
  expect(added.page).toBe("p-2a")
  expect(pagesOf(added.book).at(-1)).toEqual({
    kind: "page",
    id: "p-2a",
    type: DRAWING,
    title: "表紙",
    paper: "@matomezu/base:a5",
    orientation: "portrait",
  })
  expect(pagesOf(added.book).map(p => p.id)).toEqual(["p1", "p3", "p-2a"])
  expect(pagesOf(book)).toHaveLength(2)
})

describe("並び", () => {
  const slides = testBinder("f1", "スライド", SLIDE, testPage(SLIDE, "s1"), testPage(SLIDE, "s2", { title: "2" }))
  const mixed = testBook("b2", "混ざる", [drawingPage("p1"), slides, testPage(MARKDOWN, "t1", { title: "文書" })])

  test("並べ替えは同じブックかバインダの中だけ（ブックの並びならブックの並び、バインダの中ならそのバインダの中）", () => {
    expect(lineupOf(moveEntry(mixed, "t1", 0)).map(e => e.id)).toEqual(["t1", "p1", "f1"])
    expect(lineupOf(moveEntry(mixed, "f1", 9)).map(e => e.id)).toEqual(["p1", "t1", "f1"])
    expect(pagesOf(moveEntry(mixed, "s2", 0)).map(p => p.id)).toEqual(["p1", "s2", "s1", "t1"])
    expect(moveEntry(mixed, "nope", 0)).toEqual(mixed)
  })

  test("バインダに足すページは、そのバインダの中に入る", () => {
    const { id: _id, ...third } = testPage(SLIDE, "s3", { title: "3" })
    const added = addPage(mixed, third, { binder: "f1", index: 0 }, sequence("n"))
    if (added === NO_BINDER) throw new Error("no binder")
    expect(pagesOf(added.book).map(p => p.id)).toEqual(["p1", "n1", "s1", "s2", "t1"])
    // 無いバインダには足せない
    expect(addPage(mixed, third, { binder: "nope" }, sequence("n"))).toBe(NO_BINDER)
  })

  test("一緒に作るバインダに足すと、ページの id・バインダの id の順に振り、バインダは並びの index 番目に入る。空のバインダだけも足せる", () => {
    const { id: _id, ...first } = testPage(SLIDE, "x", { title: "1" })
    const added = addPage(
      mixed,
      first,
      { newBinder: { title: "別のスライド", pageType: SLIDE }, index: 0 },
      sequence("n"),
    )
    if (added === NO_BINDER) throw new Error("no binder")
    expect(added).toMatchObject({ page: "n1", binder: "n2" })
    expect(lineupOf(added.book).map(e => e.id)).toEqual(["n2", "p1", "f1", "t1"])
    expect(findPage(added.book, "n1")).toMatchObject({ binder: { id: "n2" } })
    const empty = addBinder(mixed, { title: "空", pageType: SLIDE }, sequence("n"))
    expect(empty.binder).toBe("n1")
    expect(lineupOf(empty.book).at(-1)).toEqual({ kind: "binder", id: "n1", title: "空", pageType: SLIDE, lineup: [] })
  })
})
