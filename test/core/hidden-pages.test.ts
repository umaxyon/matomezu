// 隠しページ（ページメタの hidden）: 無い物として扱う判定 isAbsent と、それを通る道（開く・perform・ブックと書庫が対象のアクション・書庫の並びと検索・隣のページ・名前の重なり・複製・参照エントリ・画面の履歴の戻し）
import { expect, test } from "bun:test"
import { z } from "zod"
import { USER } from "../../web/src/core/actor"
import { lineupOf, pagesOf, shownLineupOf } from "../../web/src/core/book"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { defineAction } from "../../web/src/core/def/action"
import { titleClashes } from "../../web/src/core/entry-titles"
import { HOME_ID, type Library, TRASH_ID } from "../../web/src/core/folders"
import { bookOf, tablesOf } from "../../web/src/core/folders-books"
import { withChanges } from "../../web/src/core/folders-changes"
import { isAbsent, outsideBinderIn } from "../../web/src/core/folders-tree"
import { openablePageMeta } from "../../web/src/core/library"
import { performIn, type World } from "../../web/src/core/perform-world"
import type { ItemPage } from "../../web/src/core/placed"
import { REFERABLE, referenceCheck } from "../../web/src/core/references"
import type { AnyPage, Book, StageLineup } from "../../web/src/core/schema/book"
import { followBook, newStage, openBook, openPage, shownPageId } from "../../web/src/core/stage"
import { REVERT_HIDDEN_PAGE, restoredLibrary } from "../../web/src/plugins/base/history/restore"
import { foundRowsOf } from "../../web/src/plugins/base/library/search"
import { NOTHING_SHOWN } from "../../web/src/plugins/base/library/shown-rows"
import { duplicatedBook } from "../../web/src/plugins/base/pages/book-duplicate"
import { DRAWING, drawingPage, SLIDE, testBinder, testBook, testPage } from "../lineup"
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
  controlCenter: "@matomezu/control-center:control-center",
  lang: "en" as const,
  newId: sequence(),
  now: "2026-01-01T00:00:00.000Z",
  today: "2026-01-01",
  actor: USER,
})
const worldOf = (library: Library): World => ({ ...library, settings: {}, annotations: {}, records: {}, counters: {} })
const base = (id: string) => `@matomezu/base:${id}`
const slide = (id: string, rest: object = {}) => testPage(SLIDE, id, { title: id, ...rest }) as AnyPage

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
  for (const [id, gone] of cases) expect([id, isAbsent(library(), id)]).toEqual([id, gone])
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

test("名前の重なりに隠しページは数えない", () => {
  const same = testBook("b1", "ブック", [
    drawingPage("p1", { title: "A" }),
    drawingPage("p2", { title: "A", hidden: true }),
  ])
  expect(titleClashes(tablesOf([same]), NAMING)).toEqual([])
})

test("ブックの複製は隠しページを写さない", () => {
  const copy = duplicatedBook(CORE_CATALOG, book, "写し", sequence())
  if ("declined" in copy) throw new Error(copy.declined)
  expect(pagesOf(copy).map(p => p.title)).toEqual(["前", "後"])
})

test("画面の履歴の戻しで、隠しページの中身を戻す段は断る", () => {
  const patches = { pages: { p2: { fields: { items: { set: [], was: [] } } } }, folders: {} }
  const done = restoredLibrary(library(), [{ kind: "book", id: "b1" }], patches)
  expect(done).toMatchObject({ kind: REVERT_HIDDEN_PAGE })
})

// 世界 world に、ブックが対象のアクション id を宛先 on（ブックか、ブックの外のバインダ）で行った後の書庫（行えなければ、その断り）
function bookAfter(world: World, on: string, id: string, args: unknown) {
  const done = performIn(world, id, args, { book: on }, ctxOf())
  return done.ok ? withChanges(world, done.changes ?? { pages: {}, folders: {} }) : done
}
const idsOf = (holder: StageLineup | undefined): unknown[] =>
  (holder?.lineup ?? []).map(e => (e.kind === "binder" ? [e.id, e.lineup.map(p => p.id)] : e.id))

test("ブックが対象のアクションは、見せる並びで index を数え、隠しページは前に在った物の後ろへ戻る。隠しページを名指せない", () => {
  const world = worldOf(library())
  expect(bookAfter(world, "b1", base("page-move"), { page: "p1", index: 5 })).toMatchObject({
    detail: expect.stringContaining("at most 1"),
  })
  expect(bookAfter(world, "b1", base("page-move"), { page: "p2", index: 0 })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("there is no page"),
  })
  const moved = bookAfter(world, "b1", base("page-move"), { page: "p3", index: 0 }) as Library
  expect(idsOf(bookOf(moved, "b1"))).toEqual(["p3", "p1", "p2"])
})

test("隠しページは、入っているバインダに付いていき、バインダの複製には写らない", () => {
  const binder = testBinder("n1", "束", SLIDE, slide("s1"), slide("s2", { hidden: true }), slide("s3"))
  const inside = worldOf(libraryWith([testBook("b2", "ブック", [binder, drawingPage("q1")])]))
  const moved = bookAfter(inside, "b2", base("binder-move"), { binder: "n1", index: 1 }) as Library
  expect(idsOf(bookOf(moved, "b2"))).toEqual(["q1", ["n1", ["s1", "s2", "s3"]]])
  const removed = bookAfter(inside, "b2", base("page-remove"), { page: "s1" }) as Library
  expect(idsOf(bookOf(removed, "b2"))).toEqual([["n1", ["s2", "s3"]], "q1"])
  // 入れ物ごと消えれば、隠しページも行ごと消える
  const gone = bookAfter(inside, "b2", base("binder-remove"), { binder: "n1" }) as Library
  expect([idsOf(bookOf(gone, "b2")), "s2" in gone.pages]).toEqual([["q1"], false])
  const copied = bookAfter(inside, "b2", base("binder-duplicate"), { binder: "n1" }) as Library
  const [, copy] = bookOf(copied, "b2")?.lineup ?? []
  expect(copy?.kind === "binder" && copy.lineup.map(p => p.title)).toEqual(["s1", "s3"])
  // ブックの外のバインダを、書庫の entry-duplicate で写すときも
  const outside = worldOf(libraryWith([], [binder]))
  const done = performIn(outside, base("entry-duplicate"), { entry: "n1" }, undefined, ctxOf())
  if (!done.ok) throw new Error(JSON.stringify(done))
  const after = withChanges(outside, done.changes ?? { pages: {}, folders: {} })
  const made = (done.result as { entry: string }).entry
  expect(outsideBinderIn(after, made)?.lineup.map(p => p.title)).toEqual(["s1", "s3"])
  expect(outsideBinderIn(after, "n1")?.lineup.map(p => p.id)).toEqual(["s1", "s2", "s3"])
})

test("書庫が対象のアクションも、隠しページを無い物として断る", () => {
  const world = worldOf(library())
  const cases: [string, object][] = [
    ["entry-trash", { entry: "x1" }],
    ["entry-move", { entry: "x1", into: "b1" }],
    ["entry-duplicate", { entry: "x1" }],
    ["entry-duplicate", { entry: "p2" }],
    ["entry-remove", { entry: "p2" }],
    ["entry-rename", { entry: "p2", title: "新" }],
  ]
  // 隠していなければ、どれも行える
  const shown = worldOf(
    libraryWith(
      [testBook("b1", "ブック", [drawingPage("p1", { title: "前" }), drawingPage("p2", { title: "秘密" })])],
      [drawingPage("x1", { title: "外" })],
    ),
  )
  for (const [id, args] of cases) {
    expect([id, performIn(world, base(id), args, undefined, ctxOf())]).toMatchObject([
      id,
      { ok: false, reason: "refused" },
    ])
    expect([id, performIn(shown, base(id), args, undefined, ctxOf())]).toMatchObject([id, { ok: true }])
  }
})

test("新しい参照エントリは、ゴミ箱の中の物と同じく、隠しページを指せない", () => {
  const libraryOf = (hidden: boolean) =>
    libraryWith([book, testBook("b9", "別", [drawingPage("q9")])], [drawingPage("x1", hidden ? { hidden } : {})])
  const two = libraryOf(true)
  expect(referenceCheck(two, "b9", { kind: "page", id: "x1" })).toBe("target-out-of-sight")
  expect(referenceCheck(two, "b9", { kind: "page", id: "p2" })).toBe("target-out-of-sight")
  expect(referenceCheck(two, "b9", { kind: "page", id: "p1" })).toBe(REFERABLE)
  // ブックが対象の reference-add も、書庫の library-reference-add も断り、隠していなければ置ける
  const of = { kind: "page", id: "x1" }
  for (const hidden of [true, false]) {
    const world = worldOf(libraryOf(hidden))
    const added = [
      performIn(world, base("reference-add"), { of }, { book: "b9" }, ctxOf()).ok,
      performIn(world, base("library-reference-add"), { book: "b9", of }, undefined, ctxOf()).ok,
    ]
    expect([hidden, added]).toEqual([hidden, [!hidden, !hidden]])
  }
})
