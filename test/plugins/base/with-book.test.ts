// 書庫の表に、ブックの値を置き直す・外す（base の utils/with-book.ts）

import { describe, expect, test } from "bun:test"
import { HOME_ID, type Library, NO_CHANGES, type PlainFolder } from "../../../web/src/core/folders"
import { bookOf, libraryOf } from "../../../web/src/core/folders-books"
import { rowChanges } from "../../../web/src/core/folders-changes"
import { treeHolds } from "../../../web/src/core/folders-tree"
import { REMOVED } from "../../../web/src/core/records"
import { withBook, withoutBook } from "../../../web/src/plugins/base/utils/with-book"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { worldTablesOf } from "../../support"

const b1 = testBook("b1", "一", [drawingPage("p1"), testBinder("f1", "束", SLIDE, testPage(SLIDE, "s1"))])
const b2 = testBook("b2", "二", [drawingPage("p2")])
// 書庫ホーム > フォルダ old（b1・b2）
const old: PlainFolder = {
  folderRole: "folder",
  id: "old",
  title: "旧ブック",
  lineup: [
    { kind: "book", id: "b1" },
    { kind: "book", id: "b2" },
  ],
}
const home = { folderRole: "home", id: HOME_ID, lineup: [{ kind: "folder", id: "old" }] } as const
const tables = (): Library => worldTablesOf([b1, b2], [home, old])

describe("ブックの値を書庫に置く・外す", () => {
  test("置き換えると、ブックに無くなったバインダとページは外れ、変わらない行は前の値のまま。ほかのブックと、入れているフォルダの並びは変わらない", () => {
    const t = tables()
    const kept = bookOf(t, "b1")!
    expect(withBook(t, kept).pages.p1).toBe(t.pages.p1)
    expect(rowChanges(t, withBook(t, kept))).toEqual(NO_CHANGES)
    const next = withBook(t, { ...kept, title: "改名", lineup: [kept.lineup[0]!] })
    expect(bookOf(next, "b1")).toEqual({ ...kept, title: "改名", lineup: [kept.lineup[0]!] })
    expect(Object.keys(rowChanges(t, next).pages)).toEqual(["s1", "f1-bg"])
    expect(Object.keys(rowChanges(t, next).folders).sort()).toEqual(["b1", "f1"])
    expect(next.folders.old).toBe(t.folders.old)
    expect(treeHolds(next)).toBe(true)
  })

  test("1 冊を置き換えても、ほかのブックは、書庫から組むと前と同じ値（perform が、変わったブックだけを確かめるのに頼る）", () => {
    const t = tables()
    const next = withBook(t, { ...bookOf(t, "b1")!, title: "改名" })
    expect(libraryOf(next).old).toBe(libraryOf(t).old)
    expect(libraryOf(next).b1).not.toBe(libraryOf(t).b1)
  })

  test("新しいブックは、行が足されるだけで、どのフォルダの並びにも入らない。外すと、ブックと中のバインダとページの行が無くなる", () => {
    const t = tables()
    const b3 = testBook("b3", "三", [drawingPage("p3")])
    const added = withBook(t, b3)
    expect(bookOf(added, "b3")).toEqual(b3)
    expect(added.folders.old).toBe(t.folders.old)
    const gone = withoutBook(t, "b1")
    expect(Object.keys(rowChanges(t, gone).pages).sort()).toEqual(["f1-bg", "p1", "s1"])
    expect(rowChanges(t, gone).folders).toEqual({ b1: REMOVED, f1: REMOVED })
    expect(withoutBook(t, "old")).toBe(t)
    expect(withoutBook(t, "none")).toBe(t)
  })
})
