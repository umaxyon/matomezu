// 隠しページ（ページメタの hidden）: 無い物として扱う判定 outOfSight と、それを通る道（開く・perform・書庫の並びと検索・隣のページ・名前の重なり・複製・画面の履歴の戻し）
import { expect, test } from "bun:test"
import { z } from "zod"
import { USER } from "../../web/src/core/actor"
import { lineupOf, pagesOf, shownLineupOf } from "../../web/src/core/book"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { defineAction, NO_CONTROL_CENTER } from "../../web/src/core/def/action"
import { returnedTitle, titleClashes } from "../../web/src/core/entry-titles"
import { HOME_ID, type Library, TRASH_ID } from "../../web/src/core/folders"
import { tablesOf } from "../../web/src/core/folders-books"
import { outOfSight } from "../../web/src/core/folders-tree"
import { openablePageMeta } from "../../web/src/core/library"
import { performIn } from "../../web/src/core/perform-world"
import type { ItemPage } from "../../web/src/core/placed"
import type { Book } from "../../web/src/core/schema/book"
import { followBook, newStage, openBook, openPage, shownPageId } from "../../web/src/core/stage"
import { restoredLibrary } from "../../web/src/plugins/base/history/restore"
import { foundRowsOf } from "../../web/src/plugins/base/library/search"
import { NOTHING_SHOWN } from "../../web/src/plugins/base/library/shown-rows"
import { wholeIndexOf } from "../../web/src/plugins/base/page-tabs/tab-drop"
import { duplicatedBook } from "../../web/src/plugins/base/pages/book-duplicate"
import { DRAWING, drawingPage, testBook } from "../lineup"
import { CORE_CATALOG, libraryWith, NAMING, sequence } from "../support"

const HIDE = "test:hide"

// 宛先のページを隠しページにする
const hide = defineAction({
  id: HIDE,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "page",
  attach: { pages: true },
  permissionScope: "page",
  args: z.strictObject({}),
  run: page => ({ next: { ...page, hidden: true } as ItemPage, result: {} }),
})

// 図面のタイプが hideable を名乗るかを選べる機能台帳
const catalogOf = (hideable: boolean): CoreCatalog => ({
  ...CORE_CATALOG,
  actions: new Map([...CORE_CATALOG.actions, [HIDE, hide as never]]),
  pageTypes: new Map([
    ...CORE_CATALOG.pageTypes,
    [DRAWING, { ...CORE_CATALOG.pageTypes.get(DRAWING)!, ...(hideable ? { hideable: true as const } : {}) }],
  ]),
})
const ctxOf = (hideable = true) => ({
  catalog: catalogOf(hideable),
  controlCenter: NO_CONTROL_CENTER,
  lang: "en" as const,
  newId: sequence(),
  now: "2026-01-01T00:00:00.000Z",
  today: "2026-01-01",
  actor: USER,
})
const worldOf = (library: Library) => ({ ...library, settings: {}, annotations: {}, records: {}, counters: {} })

// ブック b1 に、見えるページ p1・隠しページ p2・見えるページ p3。書庫ホームに、隠しページ x1 とゴミ箱の中のページ x2
const book = testBook("b1", "ブック", [
  drawingPage("p1", { title: "前" }),
  drawingPage("p2", { title: "秘密", hidden: true }),
  drawingPage("p3", { title: "後" }),
])
function library(b: Book = book): Library {
  const base = libraryWith([b], [drawingPage("x1", { title: "外", hidden: true })])
  return {
    pages: { ...base.pages, x2: drawingPage("x2") },
    folders: {
      ...base.folders,
      [TRASH_ID]: {
        folderRole: "trash",
        id: TRASH_ID,
        lineup: [{ kind: "page", id: "x2", trashed: "2026-01-01T00:00:00.000Z", from: [HOME_ID] }],
      },
    },
  }
}

test("無い物として扱うのは、ゴミ箱の中の物と隠しページ。隠しページを入れたブックは無い物でない", () => {
  const cases: [string, boolean][] = [
    ["p1", false],
    ["p2", true],
    ["x1", true],
    ["x2", true],
    ["b1", false],
  ]
  for (const [id, gone] of cases) expect([id, outOfSight(library(), id)]).toEqual([id, gone])
})

test("隠しページは id で開けない。ブックを開くと見せる並びの最初を開き、隠しページを名指しても替えない", () => {
  expect(openablePageMeta(library(), "p2")).toBeUndefined()
  expect(openablePageMeta(library(), "x1")).toBeUndefined()
  const hiddenFirst = testBook("b1", "ブック", [drawingPage("p2", { hidden: true }), drawingPage("p1")])
  const opened = openBook(CORE_CATALOG, newStage("s1"), hiddenFirst)
  expect(shownPageId(opened.opened)).toBe("p1")
  expect(openPage(CORE_CATALOG, opened, hiddenFirst, "p2")).toBe(opened)
})

test("開いているページが隠れたら、見せる並びの隣のページを開く", () => {
  const visible = testBook("b1", "ブック", [drawingPage("p1"), drawingPage("p2"), drawingPage("p3")])
  const at = openPage(CORE_CATALOG, openBook(CORE_CATALOG, newStage("s1"), visible), visible, "p2")
  expect(shownPageId(followBook(CORE_CATALOG, at, book, visible).opened)).toBe("p3")
})

test("隠しページを宛先にした perform は no-page で断る", () => {
  expect(performIn(worldOf(library()), HIDE, {}, { page: "p2" }, ctxOf())).toMatchObject({
    ok: false,
    reason: "no-page",
  })
})

test("hideable を名乗ったタイプのページだけを隠しページにでき、名乗らないタイプは perform が断る", () => {
  const shown = libraryWith([testBook("b1", "ブック", [drawingPage("p1")])])
  expect(performIn(worldOf(shown), HIDE, {}, { page: "p1" }, ctxOf(true))).toMatchObject({ ok: true })
  expect(performIn(worldOf(shown), HIDE, {}, { page: "p1" }, ctxOf(false))).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining("hideable"),
  })
})

test("書庫の並びと検索は、隠しページを出さない", () => {
  const titles = foundRowsOf(library(), "秘密", NAMING, NOTHING_SHOWN).map(r => r.title)
  expect(titles).toEqual([])
  expect(foundRowsOf(library(), "前", NAMING, NOTHING_SHOWN).map(r => r.title)).toEqual(["前"])
  expect(lineupOf(shownLineupOf(book)).map(e => e.id)).toEqual(["p1", "p3"])
})

test("ページタブで選んだ見せる並びの位置を、元の並びの位置に直す", () => {
  const whole = ["p1", "p2", "p3", "p4"]
  const shown = ["p1", "p3", "p4"]
  // p4 を、見せる並びの p3 の前（p4 を除いて 1 番目）へ
  expect(wholeIndexOf(whole, shown, "p4", 1)).toBe(2)
  // 見せる並びの終わりは、元の並びの終わり
  expect(wholeIndexOf(whole, shown, "p1", 2)).toBe(3)
})

test("名前の重なりに隠しページは数えず、戻すときの名前は戻す側に番号を付ける", () => {
  const same = testBook("b1", "ブック", [
    drawingPage("p1", { title: "A" }),
    drawingPage("p2", { title: "A", hidden: true }),
  ])
  const tables = tablesOf([same])
  expect(titleClashes(tables, NAMING)).toEqual([])
  expect(returnedTitle(tables, "p2", NAMING)).toBe("A 2")
  expect(returnedTitle(tables, "p1", NAMING)).toBe("A")
})

test("ブックの複製は隠しページを写さない", () => {
  const copy = duplicatedBook(CORE_CATALOG, book, "写し", sequence())
  if ("declined" in copy) throw new Error(copy.declined)
  expect(pagesOf(copy).map(p => p.title)).toEqual(["前", "後"])
})

test("画面の履歴の戻しで、隠しページの中身を戻す段は断る", () => {
  const patches = { pages: { p2: { fields: { items: { set: [], was: [] } } } }, folders: {} }
  const done = restoredLibrary(library(), [{ kind: "book", id: "b1" }], patches)
  expect(done).toMatchObject({ declined: expect.stringContaining("no-page") })
})
