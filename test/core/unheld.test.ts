// 中身を持っていないページ（ページメタだけの行）の在る世界: 在ることと名前は読め、中身を読むアクションは needs-rows で答える
import { expect, test } from "bun:test"
import { USER } from "../../web/src/core/actor"
import { type Folder, isHeld, type Library, pageIn, pageMetaRowOf } from "../../web/src/core/folders"
import { bookMetaOf, bookOf, libraryOf, unheldIn } from "../../web/src/core/folders-books"
import { withChanges } from "../../web/src/core/folders-changes"
import { performIn, permittedIn, type World } from "../../web/src/core/perform-world"
import { deadReferences } from "../../web/src/core/references"
import type { AnyPage } from "../../web/src/core/schema/book"
import { followLibrary, NO_STAGES_LEFT, newWorkspace } from "../../web/src/core/workspace"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { CORE_CATALOG, libraryWith, sequence } from "../support"

const base = (id: string) => `@matomezu/base:${id}`

const ctxOf = () =>
  ({
    catalog: CORE_CATALOG,
    controlCenter: "@matomezu/control-center:control-center",
    lang: "en" as const,
    newId: sequence(),
    now: "2026-01-01T00:00:00.000Z",
    today: "2026-01-01",
    actor: USER,
  }) as unknown as Parameters<typeof performIn>[4]

// ブック A（図 a1 と、スライドのバインダ x1）と、ブック B（図 b1）と、ブックの外の図 o1。unheld の行は中身を持っていない行にする
function start(...unheld: string[]): World {
  const library = libraryWith(
    [
      testBook("A", "A", [
        drawingPage("a1", { title: "全体図" }),
        testBinder("x1", "説明", SLIDE, testPage(SLIDE, "s1", { title: "1" }) as AnyPage),
      ]),
      testBook("B", "B", [drawingPage("b1", { title: "設計" })]),
    ],
    [drawingPage("o1", { title: "外" })],
  )
  const pages = { ...library.pages }
  for (const id of unheld) pages[id] = pageMetaRowOf(pages[id]!)
  return { ...library, pages, settings: {}, annotations: {}, records: {}, counters: {} }
}

const run = (world: World, action: string, args: unknown, on?: Parameters<typeof performIn>[3]) =>
  performIn(world, base(action), args, on, ctxOf())

test("ページメタだけの行は、土台のフィールドを残して中身を落とし、持っていない印を付ける", () => {
  const row = start().pages.a1!
  const meta = pageMetaRowOf(row)
  expect(isHeld(row)).toBe(true)
  expect(isHeld(meta)).toBe(false)
  expect(meta).toMatchObject({
    kind: "page",
    id: "a1",
    type: row.type,
    title: "全体図",
    paper: row.paper,
    unheld: true,
  })
  expect("items" in meta).toBe(false)
})

test("中身を持っていないページの在るブック・バインダは組まず、持っていないページを unheldIn が挙げる", () => {
  const world = start("s1")
  expect(bookOf(world, "A")).toBeUndefined()
  expect(bookOf(world, "B")).toBeDefined()
  expect(Object.keys(libraryOf(world))).toEqual(["B"])
  expect(unheldIn(world, "A")).toEqual(["s1"])
  expect(unheldIn(world, "x1")).toEqual(["s1"])
  expect(unheldIn(world, "B")).toEqual([])
  expect(pageIn(world.pages, "s1")).toBeUndefined()
})

test("宛先のブックに中身を持っていないページがあれば、ブック・ページ・アノテーションが対象のアクションは needs-rows でそのページを名指す", () => {
  const world = start("a1")
  expect(run(world, "page-remove", { page: "a1" }, { book: "A" })).toEqual({
    ok: false,
    reason: "needs-rows",
    books: ["a1"],
  })
  expect(run(world, "page-update", { title: "新" }, { page: "s1" })).toEqual({
    ok: false,
    reason: "needs-rows",
    books: ["a1"],
  })
  expect(run(start("o1"), "page-update", { title: "新" }, { page: "o1" })).toEqual({
    ok: false,
    reason: "needs-rows",
    books: ["o1"],
  })
})

test("中身を持っていないページがどこかにあれば、書庫が対象のアクションは needs-rows で答える", () => {
  expect(run(start("b1"), "entry-trash", { entry: "o1" })).toEqual({ ok: false, reason: "needs-rows", books: ["b1"] })
  expect(run(start(), "entry-trash", { entry: "o1" }).ok).toBe(true)
})

test("ブックの外のバインダが宛先のアクションは、ほかのブックの中身を持っていなくても、画面で行える（中身を持たないブックはページメタで組めるかを見る）", () => {
  const library = libraryWith(
    [testBook("B", "B", [drawingPage("b1")])],
    [
      testBinder(
        "x1",
        "説明",
        SLIDE,
        testPage(SLIDE, "s1", { title: "1" }) as AnyPage,
        testPage(SLIDE, "s2", { title: "2" }) as AnyPage,
      ),
    ],
  )
  const world = (...unheld: string[]): World => {
    const pages = { ...library.pages }
    for (const id of unheld) pages[id] = pageMetaRowOf(pages[id]!)
    return { ...library, pages, settings: {}, annotations: {}, records: {}, counters: {} }
  }
  const moved = (w: World) => run(w, "page-move", { page: "s2", index: 0 }, { book: "x1" })
  const held = moved(world())
  expect(held.ok).toBe(true)
  expect(moved(world("b1"))).toEqual(held)
  // バインダの中のページの中身を持っていなければ、needs-rows
  expect(moved(world("s1"))).toMatchObject({ ok: false, reason: "needs-rows" })
})

test("中身を持っていないページは在る物として読む: ほかのブックから指せて、参照エントリは外れない", () => {
  const world = start("a1")
  const done = run(world, "reference-add", { of: { kind: "page", id: "a1" } }, { book: "B" })
  if (!done.ok) throw new Error(JSON.stringify(done))
  const now: Library = withChanges(world, done.changes!)
  const b = now.folders.B as Folder & { folderRole: "book" }
  expect(b.lineup.some(r => r.kind === "reference" && r.of.id === "a1")).toBe(true)
  expect(deadReferences(now)).toEqual({})
  // 持っているブックのページを直すアクションは、ほかのブックが中身を持っていなくても行える
  expect(run(world, "page-update", { title: "新" }, { page: "b1" }).ok).toBe(true)
})

test("開いているブックの中身をまだ持っていなくても、ステージは無くなったとせず、そのままにする（ゴミ箱の中なら閉じる）", () => {
  const world = start()
  const ws = newWorkspace(CORE_CATALOG, libraryOf(world).B!)
  const unheld = start("b1")
  expect(followLibrary(CORE_CATALOG, ws, {}, { ...unheld, books: libraryOf(unheld) }, {})).toBe(ws)
  const trashed = run(world, "entry-trash", { entry: "B" })
  if (!trashed.ok) throw new Error(JSON.stringify(trashed))
  const was = withChanges(world, trashed.changes!)
  const now = { ...was, pages: { ...was.pages, b1: pageMetaRowOf(was.pages.b1!) } }
  expect(followLibrary(CORE_CATALOG, ws, {}, { ...now, books: libraryOf(now) }, {})).toBe(NO_STAGES_LEFT)
})

test("ブックメタは、中身を持っていないページが在っても組み、中身を持っているときと同じ値になる（ページの中身は入らない）", () => {
  const full = bookMetaOf(start(), "A")
  const unheld = bookMetaOf(start("a1", "s1"), "A")
  expect(unheld).toEqual(full!)
  expect(full?.lineup.map(e => e.kind)).toEqual(["page", "binder"])
  expect(full?.lineup.some(e => "items" in e || "unheld" in e)).toBe(false)
  const world = start("a1")
  expect(bookMetaOf(world, "A")).toBe(bookMetaOf(world, "A")!)
})

// ブック B をロックし、図 b1 もロックした世界（unheld の行は中身を持っていない行にする）
function locked(...unheld: string[]): World {
  const world = start()
  const pages: Record<string, World["pages"][string]> = {
    ...world.pages,
    b1: { ...world.pages.b1!, locked: true as const },
  }
  for (const id of unheld) pages[id] = pageMetaRowOf(pages[id]!)
  const folders = { ...world.folders, B: { ...world.folders.B!, locked: true } } as World["folders"]
  return { ...world, pages, folders }
}

test("行う前の問いは、中身を持っていないブックとページにも、中身を持っているときと同じ答えを返す", () => {
  const ask = (world: World, action: string, args: unknown, on?: Parameters<typeof permittedIn>[3]) =>
    permittedIn(world, base(action), args, on, ctxOf())
  for (const [action, args, on] of [
    ["entry-rename", { entry: "b1", title: "x" }, undefined],
    ["page-update", {}, { page: "b1" }],
    ["page-add", {}, { book: "B" }],
  ] as const) {
    const full = ask(locked(), action, args, on)
    expect(full).toMatchObject({ ok: false, reason: "denied" })
    expect(ask(locked("b1"), action, args, on)).toEqual(full)
  }
})
