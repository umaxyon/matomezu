// 隠しページ（ページメタの hidden）: 無い物として扱う判定 isAbsent と、それを通る道（開く・perform・ブックと書庫が対象のアクション・書庫の並びと検索・隣のページ・名前の重なり・複製・参照エントリ・画面の履歴の戻し）
import { expect, test } from "bun:test"
import { z } from "zod"
import { USER } from "../../web/src/core/actor"
import { foldersWithoutHiddenOf, lineupOf, pagesOf, shownLineupOf } from "../../web/src/core/book"
import { buildCoreCatalog, type CoreCatalog } from "../../web/src/core/core-catalog"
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
import { patchesToward, REVERT_HIDDEN_PAGE, restoredLibrary } from "../../web/src/plugins/base/history/restore"
import { indexBefore } from "../../web/src/plugins/base/library/drop"
import { foundRowsOf } from "../../web/src/plugins/base/library/search"
import { NOTHING_SHOWN } from "../../web/src/plugins/base/library/shown-rows"
import { DRAWING, drawingPage, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { BUILTIN_PARTS, CORE_CATALOG, libraryWith, NAMING, newStore, sequence } from "../support"

const HIDE = "test:hide"
const UNCLAIMED = "test:hide-unclaimed"

// 書庫のエントリ entry（ページ）を、hidden のとおりに隠しページにする・戻す（許可スコープの where "hide" を名乗る）
const hide = defineAction({
  id: HIDE,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "library",
  permissionScope: { entry: "entry", where: "hide" },
  history: false,
  args: z.strictObject({ entry: z.string(), hidden: z.boolean() }),
  run: (library, args) => {
    const { hidden: _, ...page } = library.pages[args.entry]!
    const next = args.hidden ? { ...page, hidden: true as const } : page
    return { next: { ...library, pages: { ...library.pages, [args.entry]: next } }, result: {} }
  },
})

// 宛先のページを隠しページにする（where "hide" を名乗らない）
const unclaimed = defineAction({
  id: UNCLAIMED,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "page",
  attach: { pages: true },
  permissionScope: "page",
  args: z.strictObject({}),
  run: page => ({ next: { ...page, hidden: true } as ItemPage, result: {} }),
})

// 台帳を組んだときの error の番号
const codesOf = (parts: typeof BUILTIN_PARTS): string[] => {
  try {
    buildCoreCatalog(parts)
  } catch (e) {
    return ((e as { details?: readonly { code: string }[] }).details ?? []).map(d => d.code)
  }
  return []
}

// 書庫が対象のアクションの run が受けた書庫を、seen に残す（何も変えない）
const SPY = "test:spy"
const seen: Library[] = []
const spy = defineAction({
  id: SPY,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "library",
  permissionScope: "unknown",
  args: z.strictObject({}),
  run: library => {
    seen.push(library)
    return { next: library, result: {} }
  },
})

// 図面のタイプが hideable を名乗るかを選べる機能台帳
const catalogOf = (hideable: boolean): CoreCatalog => ({
  ...CORE_CATALOG,
  actions: new Map([
    ...CORE_CATALOG.actions,
    [HIDE, hide as never],
    [UNCLAIMED, unclaimed as never],
    [SPY, spy as never],
  ]),
  controlCenters: new Map(
    [...CORE_CATALOG.controlCenters].map(([id, c]) => [
      id,
      { ...c, actions: [...c.actions, HIDE as never, SPY as never] },
    ]),
  ),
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
  expect(performIn(worldOf(library()), UNCLAIMED, {}, { page: "p2" }, ctxOf())).toMatchObject({
    ok: false,
    reason: "no-page",
  })
})

test("hideable を名乗ったタイプのページだけを隠しページにでき、名乗らないタイプは perform が断る", () => {
  const shown = libraryWith([testBook("b1", "ブック", [drawingPage("p1")])])
  const args = { entry: "p1", hidden: true }
  expect(performIn(worldOf(shown), HIDE, args, undefined, ctxOf(true))).toMatchObject({ ok: true })
  expect(performIn(worldOf(shown), HIDE, args, undefined, ctxOf(false))).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining("hideable"),
  })
})

test('隠しページかを変えてよいのは where "hide" を名乗るアクションだけ（隠すのも戻すのも）', () => {
  const shown = libraryWith([testBook("b1", "ブック", [drawingPage("p1")])])
  expect(performIn(worldOf(shown), UNCLAIMED, {}, { page: "p1" }, ctxOf())).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining('where "hide"'),
  })
  expect(performIn(worldOf(library()), HIDE, { entry: "p2", hidden: false }, undefined, ctxOf())).toMatchObject({
    ok: true,
  })
})

test("書庫の並びと検索は、隠しページを出さない（画面は、隠しページを除いた並び foldersWithoutHiddenOf を受ける）", () => {
  const shown = { pages: library().pages, folders: foldersWithoutHiddenOf(library()) }
  const titles = foundRowsOf(shown, "秘密", NAMING, NOTHING_SHOWN).map(r => r.title)
  expect(titles).toEqual([])
  expect(foundRowsOf(shown, "前", NAMING, NOTHING_SHOWN).map(r => r.title)).toEqual(["前"])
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
  const world = worldOf(library())
  const done = performIn(world, base("entry-duplicate"), { entry: "b1" }, undefined, ctxOf())
  if (!done.ok) throw new Error(JSON.stringify(done))
  const copy = bookOf(
    withChanges(world, done.changes ?? { pages: {}, folders: {} }),
    (done.result as { entry: string }).entry,
  )
  expect(copy && pagesOf(copy).map(p => p.title)).toEqual(["前", "後"])
})

test("画面の履歴の戻しは、隠しページにする・戻すを戻さない（ほかの所は戻す）", () => {
  const was = drawingPage("p2", { title: "秘密" }) as { title: string }
  const patches = {
    pages: { p2: { fields: { hidden: { set: undefined, was: true }, title: { set: "前の名", was: was.title } } } },
    folders: {},
  }
  const done = restoredLibrary(library(), [{ kind: "book", id: "b1" }], patches)
  if (done === "unchanged" || "declined" in done) throw new Error(String(done))
  expect(done.pages.p2).toMatchObject({ hidden: true, title: "前の名" })
  const only = { pages: { x1: { fields: { hidden: { absent: true as const, was: true } } } }, folders: {} }
  expect(restoredLibrary(library(), [{ kind: "page", id: "x1" }], only)).not.toMatchObject({ pages: expect.anything() })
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
  expect(referenceCheck(two, "b9", { kind: "page", id: "x1" })).toBe("no-target")
  expect(referenceCheck(two, "b9", { kind: "page", id: "p2" })).toBe("no-target")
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

test("書庫が対象のアクションの index は、見せる並び（隠しページを除く）で数える", () => {
  // 書庫ホーム: x1（隠しページ）・o1・o2。o2 を見せる並びの 0 番目へ動かすと、o1 の前に入る
  const home = libraryWith(
    [],
    [
      drawingPage("x1", { title: "x1", hidden: true }),
      drawingPage("o1", { title: "o1" }),
      drawingPage("o2", { title: "o2" }),
    ],
  )
  const moved = performIn(
    worldOf(home),
    base("entry-move"),
    { entry: "o2", into: HOME_ID, index: 0 },
    undefined,
    ctxOf(),
  )
  if (!moved.ok) throw new Error(JSON.stringify(moved))
  const after = withChanges(worldOf(home), moved.changes ?? { pages: {}, folders: {} })
  const shown = (l: Library) => shownLineupOf(l.folders[HOME_ID]!, l.pages).lineup.map(e => e.id)
  expect(shown(after)).toEqual(["o2", "o1"])
  // 見せる並びの長さを越える index は断る（隠しページの分は数えない）
  const past = performIn(
    worldOf(home),
    base("entry-move"),
    { entry: "o1", into: HOME_ID, index: 2 },
    undefined,
    ctxOf(),
  )
  expect(past.ok).toBe(false)
  // ブックの並びに置く参照エントリも、見せる並びで数える（p1・p2〈隠しページ〉・p3 の 1 番目は p3 の前）
  const two = libraryWith([book, testBook("b9", "別", [drawingPage("q9")])])
  const added = performIn(
    worldOf(two),
    base("library-reference-add"),
    { book: "b1", of: { kind: "page", id: "q9" }, index: 1 },
    undefined,
    ctxOf(),
  )
  if (!added.ok) throw new Error(JSON.stringify(added))
  const ids = lineupOf(bookOf(withChanges(worldOf(two), added.changes!), "b1")!).map(e => e.kind)
  expect(ids).toEqual(["page", "page", "reference", "page"])
})

test("中が隠しページだけのブックの外のバインダは、無い物として扱う", () => {
  const binder = testBinder("n1", "束", SLIDE, slide("s1", { hidden: true }), slide("s2", { hidden: true }))
  const lib = libraryWith([testBook("b9", "別", [drawingPage("q9")])], [binder, drawingPage("o1")])
  expect(isAbsent(lib, "n1")).toBe(true)
  expect(foldersWithoutHiddenOf(lib)[HOME_ID]!.lineup.map(e => e.id)).not.toContain("n1")
  expect(referenceCheck(lib, "b9", { kind: "binder", id: "n1" })).toBe("no-target")
  expect(performIn(worldOf(lib), base("binder-duplicate"), { binder: "n1" }, { book: "n1" }, ctxOf()).ok).toBe(false)
  // 1 枚でも見えるページが在れば、見える
  const one = libraryWith([], [testBinder("n1", "束", SLIDE, slide("s1", { hidden: true }), slide("s2"))])
  expect(isAbsent(one, "n1")).toBe(false)
})

test("書庫の画面のドラッグは、見せる並びで数えた index を entry-move に渡し、隠しページの隣でもずれない", () => {
  // 書庫ホーム: o1・x1（隠しページ）・o2・o3。o3 を o1 の後ろ（見せる並びの次の行 o2 の前）へ落とす
  const raw = libraryWith(
    [],
    [
      drawingPage("o1", { title: "o1" }),
      drawingPage("x1", { title: "x1", hidden: true }),
      drawingPage("o2", { title: "o2" }),
      drawingPage("o3", { title: "o3" }),
    ],
  )
  const shown = { pages: raw.pages, folders: foldersWithoutHiddenOf(raw) }
  const index = indexBefore(CORE_CATALOG, shown, HOME_ID, "o3", "o2")
  const moved = performIn(worldOf(raw), base("entry-move"), { entry: "o3", into: HOME_ID, index }, undefined, ctxOf())
  if (!moved.ok) throw new Error(JSON.stringify(moved))
  const after = withChanges(worldOf(raw), moved.changes ?? { pages: {}, folders: {} })
  expect(after.folders[HOME_ID]!.lineup.map(e => e.id)).toEqual(["o1", "x1", "o3", "o2"])
})

test("隠しページを入れたバインダを消して戻すと、隠しページも隠しページのまま戻る", async () => {
  const binder = testBinder("n1", "束", SLIDE, slide("s1"), slide("s2", { hidden: true }), slide("s3"))
  const store = newStore({ books: [testBook("b1", "ブック", [binder, drawingPage("q1")])] })
  const perform = store.actions.perform as (id: string, args: unknown, on?: unknown) => { ok: boolean }
  expect(perform(base("binder-remove"), { binder: "n1" }, { book: "b1" }).ok).toBe(true)
  await Promise.resolve()
  const step = store.state.getState().history.b1?.undo.at(-1)
  if (!step) throw new Error("no step")
  const undone = perform(base("history-revert"), {
    outermosts: step.outermosts.map(id => ({ kind: "book" as const, id })),
    pages: patchesToward(step.pages, "before"),
    folders: patchesToward(step.folders, "before"),
  })
  expect(undone).toMatchObject({ ok: true })
  expect(idsOf(store.state.getState().books.b1)).toEqual([["n1", ["s1", "s2", "s3"]], "q1"])
  expect(store.state.getState().pages.s2).toMatchObject({ hidden: true })
  // やり直す（消す）と、隠しページも行ごと消える
  store.actions.moveHistory("b1", "undo")
  const redo = store.state.getState().history.b1?.redo.at(-1)
  if (!redo) throw new Error("no redo step")
  const redone = perform(base("history-revert"), {
    outermosts: redo.outermosts.map(id => ({ kind: "book" as const, id })),
    pages: patchesToward(redo.pages, "after"),
    folders: patchesToward(redo.folders, "after"),
  })
  expect(redone).toMatchObject({ ok: true })
  expect([idsOf(store.state.getState().books.b1), "s2" in store.state.getState().pages]).toEqual([["q1"], false])
})

test('書庫が対象のアクションの run は隠しページ抜きの書庫を受け、隠しページは元の入れ物に戻る（where "hide" を名乗るアクションは素の書庫）', () => {
  const world = worldOf(library())
  seen.length = 0
  const same = performIn(world, SPY, {}, undefined, ctxOf())
  expect([same.ok, (same as { changes?: unknown }).changes]).toEqual([true, undefined])
  const [got] = seen
  expect(["p2" in (got?.pages ?? {}), "x1" in (got?.pages ?? {}), got?.folders.b1?.lineup.map(r => r.id)]).toEqual([
    false,
    false,
    ["p1", "p3"],
  ])
  // 前に在った物が無くなれば、隠しページは入れ物の先頭へ戻る
  const removed = performIn(world, base("entry-remove"), { entry: "p1" }, undefined, ctxOf())
  if (!removed.ok) throw new Error(JSON.stringify(removed))
  const after = withChanges(world, removed.changes ?? { pages: {}, folders: {} })
  expect([idsOf(bookOf(after, "b1")), after.pages.p2]).toMatchObject([["p2", "p3"], { hidden: true }])
  // 隠しページを名指して戻すアクションは、隠れたページを受ける
  expect(performIn(world, HIDE, { entry: "p2", hidden: false }, undefined, ctxOf())).toMatchObject({ ok: true })
})

test('where "hide" を名乗るアクションは、名指していないページの隠しページかを変えられない', () => {
  const both = {
    ...hide,
    id: "test:hide-both",
    run: (library: Library) => {
      const pages = {
        ...library.pages,
        p1: { ...library.pages.p1!, hidden: true as const },
        p3: { ...library.pages.p3!, hidden: true as const },
      }
      return { next: { ...library, pages }, result: {} }
    },
  } as never as typeof hide
  const ctx = ctxOf()
  const catalog = {
    ...ctx.catalog,
    actions: new Map([...ctx.catalog.actions, [both.id, both as never]]),
    controlCenters: new Map(
      [...ctx.catalog.controlCenters].map(([id, c]) => [id, { ...c, actions: [...c.actions, both.id as never] }]),
    ),
  }
  expect(
    performIn(worldOf(library()), both.id, { entry: "p1", hidden: true }, undefined, { ...ctx, catalog }),
  ).toMatchObject({
    ok: false,
    detail: expect.stringContaining("only the pages it names"),
  })
})

test('where "hide" を名乗るアクションは history: false が要る（台帳アセンブルは E147、関数の許可スコープは perform が断る）', () => {
  const inHistory = { ...hide, id: "test:hide-history", history: undefined }
  expect(codesOf({ ...BUILTIN_PARTS, actions: [...BUILTIN_PARTS.actions, inHistory as never] })).toContain("E147")
  const scoped = {
    ...hide,
    id: "test:hide-scoped",
    history: undefined,
    permissionScope: (args: { entry: string }) => ({
      books: [],
      creates: [],
      entries: [{ entry: args.entry, where: "hide" as const }],
    }),
  } as never as typeof hide
  const ctx = ctxOf()
  const catalog = {
    ...ctx.catalog,
    actions: new Map([...ctx.catalog.actions, [scoped.id, scoped as never]]),
    controlCenters: new Map(
      [...ctx.catalog.controlCenters].map(([id, c]) => [id, { ...c, actions: [...c.actions, scoped.id as never] }]),
    ),
  }
  expect(
    performIn(worldOf(library()), scoped.id, { entry: "p1", hidden: true }, undefined, { ...ctx, catalog }),
  ).toMatchObject({
    ok: false,
    detail: expect.stringContaining("history: false"),
  })
})

test("隠しページにする・戻すのは、ロック中の物も、答えの形を書いたタイプのページも、ブックの中でも外でも止めない", () => {
  const ctx = ctxOf()
  const drawing = ctx.catalog.pageTypes.get(DRAWING)!
  const answers = { schema: z.string(), problem: () => null, aiAnswer: () => "" }
  const catalog = {
    ...ctx.catalog,
    pageTypes: new Map(ctx.catalog.pageTypes).set(DRAWING, { ...drawing, answer: answers }),
  }
  const locked = testBook("b1", "ブック", [
    drawingPage("p1", { title: "前", locked: true }),
    drawingPage("p3", { title: "後" }),
  ])
  const world = worldOf(libraryWith([{ ...locked, locked: true }], [drawingPage("x1", { locked: true })]))
  for (const entry of ["p1", "x1"]) {
    const hidden = performIn(world, HIDE, { entry, hidden: true }, undefined, { ...ctx, catalog })
    if (!hidden.ok) throw new Error(`${entry}: ${JSON.stringify(hidden)}`)
    const after = worldOf(withChanges(world, hidden.changes ?? { pages: {}, folders: {} }))
    expect([entry, performIn(after, HIDE, { entry, hidden: false }, undefined, { ...ctx, catalog }).ok]).toEqual([
      entry,
      true,
    ])
  }
})
