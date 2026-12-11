// ページとフォルダの表（core/folders.ts・folders-books.ts・folders-changes.ts）: ブックを表に分け、表からブックを組み、変わりを表への書き込みに分ける

import { expect, test } from "bun:test"
import { USER } from "../../web/src/core/actor"
import { putPage } from "../../web/src/core/book"
import { checkBooks } from "../../web/src/core/book-read"
import { NO_CONTROL_CENTER } from "../../web/src/core/def/action"
import {
  type BinderFolder,
  HOME_ID,
  type Library,
  type PlainFolder,
  type TableChanges,
  TRASH_ID,
} from "../../web/src/core/folders"
import { bookOf, libraryOf, recordsOf, tablesOf } from "../../web/src/core/folders-books"
import { changesBetween, settledOn, withChanges } from "../../web/src/core/folders-changes"
import { bookIdOf, foldersOver, NO_OUTERMOST, outermostOf } from "../../web/src/core/folders-tree"
import { rawBooksOf } from "../../web/src/core/folders-unreadable"
import { changesByOutermost } from "../../web/src/core/history"
import { performIn } from "../../web/src/core/perform-world"
import { REMOVED } from "../../web/src/core/records"
import type { Book } from "../../web/src/core/schema/book"
import { putBinder, removePage } from "../../web/src/plugins/base/utils/lineup"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { CORE_CATALOG, sequence } from "../support"

const box = (id: string) => ({ id, item: "@matomezu/box:shape-nest-box", x: 0, y: 0, props: {} })
const book = testBook("b1", "ブック", [
  drawingPage("p1", { items: [box("a")] }),
  testBinder(
    "f1",
    "スライド",
    SLIDE,
    testPage(SLIDE, "s1", { title: "1 枚目" }),
    testPage(SLIDE, "s2", { title: "2" }),
  ),
  drawingPage("p2", { title: "2" }),
])
const other = testBook("b2", "別", [drawingPage("x1")])

test("ブックは、ブックのフォルダ・バインダ・ページに分かれる。フォルダはエントリの id を順に持ち、ページの中身を持たない", () => {
  const { folders, pages } = recordsOf(book)
  expect(folders).toEqual([
    {
      id: "b1",
      title: "ブック",
      folderRole: "book",
      lineup: [
        { kind: "page", id: "p1" },
        { kind: "binder", id: "f1" },
        { kind: "page", id: "p2" },
      ],
    },
    {
      id: "f1",
      title: "スライド",
      folderRole: "binder",
      pageType: SLIDE,
      lineup: [
        { kind: "page", id: "s1" },
        { kind: "page", id: "s2" },
      ],
      // バインダ背景のページは、並びの外に id だけを持つ
      background: { kind: "page", id: "f1-bg" },
    },
  ])
  expect(pages.map(p => p.id)).toEqual(["p1", "s1", "s2", "f1-bg", "p2"])
})

test("分けた表から組むと、元のブックの値に戻る（同じ値）。表が変わっていなければ、組んだ一覧も同じ値", () => {
  const tables = tablesOf([book, other])
  expect(bookOf(tables, "b1")).toBe(book)
  expect(libraryOf(tables)).toEqual({ b1: book, b2: other })
  expect(libraryOf(tables)).toBe(libraryOf(tablesOf([book, other])))
  expect(bookOf(tables, "f1")).toBeUndefined()
  expect(bookOf(tables, "nope")).toBeUndefined()
})

test("ページを 1 枚変えると、書くのはそのページだけ。組み直すと、ほかのブック・バインダ・ページは同じ値のまま", () => {
  const next = putPage(book, drawingPage("p1", { title: "改", items: [box("a")] }))
  const changes = changesBetween([book], [next])
  expect(Object.keys(changes.pages)).toEqual(["p1"])
  expect(changes.folders).toEqual({})
  const tables = withChanges(tablesOf([book, other]), changes)
  const made = bookOf(tables, "b1") as Book
  expect(made).toEqual(next)
  expect(made.lineup[1]).toBe(book.lineup[1])
  expect(made.lineup[2]).toBe(book.lineup[2])
  expect(bookOf(tables, "b2")).toBe(other)
})

test("ブックの名前を変えると、書くのはブックのフォルダだけ。バインダの名前ならバインダだけ。中身の同じ値を作り直しただけなら、何も書かない", () => {
  const retitled = changesBetween([book], [{ ...book, title: "改" }])
  expect(retitled.pages).toEqual({})
  expect(Object.keys(retitled.folders)).toEqual(["b1"])
  expect(retitled.folders.b1).toMatchObject({ id: "b1", title: "改", folderRole: "book" })
  const renamed = changesBetween([book], [putBinder(book, "f1", f => ({ ...f, title: "改" }))])
  expect(Object.keys(renamed.folders)).toEqual(["f1"])
  expect(renamed.pages).toEqual({})
  const rebuilt = JSON.parse(JSON.stringify(book)) as Book
  expect(changesBetween([book], [rebuilt])).toEqual({ pages: {}, folders: {} })
})

test("ページを消すと、ページは removed、入れていたフォルダは書き直す。ブックが無くなれば、そのフォルダ・バインダ・ページの全部が removed", () => {
  const removed = changesBetween([book], [removePage(book, "s2")])
  expect(removed.pages).toEqual({ s2: "removed" })
  expect(Object.keys(removed.folders)).toEqual(["f1"])
  const gone = changesBetween([book, other], [other])
  expect(gone).toEqual({
    pages: { p1: "removed", s1: "removed", s2: "removed", "f1-bg": "removed", p2: "removed" },
    folders: { b1: "removed", f1: "removed" },
  })
  expect(libraryOf(withChanges(tablesOf([book, other]), gone))).toEqual({ b2: other })
})

test("ページを入れているフォルダの列は近い順（バインダ → ブック）。持ち主のブックは、そこから引く", () => {
  const { folders } = tablesOf([book, other])
  expect(foldersOver(folders, "s1").map(f => f.id)).toEqual(["f1", "b1"])
  expect(foldersOver(folders, "p2").map(f => f.id)).toEqual(["b1"])
  expect(foldersOver(folders, "nope")).toEqual([])
  expect(bookIdOf(folders, "s2")).toBe("b1")
  expect(bookIdOf(folders, "x1")).toBe("b2")
})

test("知らされた表は、中身の同じページ・フォルダを今の値に寄せる。中身の変わったページも、変わらないアイテムは今の値。全部同じなら今の表のまま", () => {
  const now = tablesOf([book, other])
  const again = tablesOf([JSON.parse(JSON.stringify(book)) as Book, JSON.parse(JSON.stringify(other)) as Book])
  expect(settledOn(again, now)).toBe(now)
  const changed = withChanges(again, changesBetween([other], [{ ...other, title: "改" }]))
  const settled = settledOn(changed, now)
  expect(settled.pages).toBe(now.pages)
  expect(settled.folders.b1).toBe(now.folders.b1)
  expect(settled.folders.b2).not.toBe(now.folders.b2)
  // p1 に箱を 1 つ足しても、前からの箱 a は今の値のまま
  const p1 = again.pages.p1 as unknown as { items: object[] }
  const added = settledOn(
    { ...again, pages: { ...again.pages, p1: { ...p1, items: [...p1.items, box("b")] } as never } },
    now,
  )
  const items = (p: unknown) => (p as { items: object[] }).items
  expect(added.pages.p1).not.toBe(now.pages.p1)
  expect(items(added.pages.p1)).toHaveLength(2)
  expect(items(added.pages.p1)[0]).toBe(items(now.pages.p1)[0])
  expect(added.pages.s1).toBe(now.pages.s1)
})

test("新しく足すページの id が、状態のほかのブックにもう在れば断る（ページは、ちょうど 1 つのフォルダに入る）", () => {
  const world = { ...tablesOf([book, other]), settings: {}, annotations: {}, records: {}, counters: {} }
  const ctx = (ids: string[]) => ({
    catalog: CORE_CATALOG,
    controlCenter: NO_CONTROL_CENTER,
    lang: "en" as const,
    newId: () => ids.shift() ?? sequence()(),
    now: "2026-01-01T00:00:00.000Z",
    today: "2026-01-01",
    actor: USER,
  })
  const add = (ids: string[]) =>
    performIn(
      world,
      "@matomezu/base:page-add",
      { type: "@matomezu/drawing:drawing", title: "足す" },
      { book: "b2" },
      ctx(ids),
    )
  // b1 のページの id と重なる
  expect(add(["p1"])).toMatchObject({ ok: false, reason: "refused" })
  // b1 のバインダの id、ブックの id とも重ならない
  expect(add(["f1"])).toMatchObject({ ok: false, reason: "refused" })
  expect(add(["b1"])).toMatchObject({ ok: false, reason: "refused" })
  const done = add(["fresh"])
  expect(done).toMatchObject({ ok: true, result: { page: "fresh" } })
  if (!done.ok) return
  expect(Object.keys(done.changes?.pages ?? {})).toEqual(["fresh"])
  expect(Object.keys(done.changes?.folders ?? {})).toEqual(["b2"])
})

test("先のブックがもう使っている id（ページ・バインダ・ブックの id）を持つブックは、読めないブック（W006）にする", () => {
  const twin = testBook("b3", "重なり", [drawingPage("p1")])
  const taken = testBook("p2", "ページの id と同じブック", [drawingPage("y1")])
  const done = checkBooks(CORE_CATALOG, [book, other, twin, taken])
  expect(done.books.map(b => b.id)).toEqual(["b1", "b2"])
  expect(done.warnings.map(w => [w.code, w.params.book])).toEqual([
    ["W006", "b3"],
    ["W006", "p2"],
  ])
})

test("読んだままのページとフォルダから、ブックの本文を組む。id だけのエントリは表の中身に替え、中身ごと残っているエントリ・表に無いエントリ・形の壊れたフォルダは、そのまま返す", () => {
  const { pages, folders } = tablesOf([book, other])
  const raw = rawBooksOf(Object.values(pages), Object.values(folders))
  // 分けた物から組むと、元のブックと同じ中身（バインダは、ブックのエントリになり、1 冊には数えない）
  expect(raw).toEqual([book, other])
  const broken = { id: "z1", title: "壊れた", folderRole: "book", lineup: "nope" }
  const kept = {
    id: "z2",
    title: "残り",
    folderRole: "book",
    lineup: [
      { kind: "page", id: "gone" },
      { kind: "page", id: "x1", title: "中身ごと" },
      { kind: "memo", id: "m" },
    ],
  }
  expect(rawBooksOf(Object.values(pages), [broken, kept, "text"])).toEqual([
    { id: "z1", title: "壊れた", lineup: "nope" },
    {
      id: "z2",
      title: "残り",
      lineup: [
        { kind: "page", id: "gone" },
        { kind: "page", id: "x1", title: "中身ごと" },
        { kind: "memo", id: "m" },
      ],
    },
    "text",
  ])
})

test("同じフォルダと同じ中身からは、同じ値のブックの本文を組む。ページが 1 枚変われば、そのブックだけ組み直す", () => {
  const { pages, folders } = tablesOf([book, other])
  const rows = (table: Readonly<Record<string, unknown>>) => Object.values(table)
  const [first, second] = rawBooksOf(rows(pages), rows(folders))
  const again = rawBooksOf(rows(pages), rows(folders))
  expect(again[0]).toBe(first)
  expect(again[1]).toBe(second)
  const changed = rawBooksOf(rows({ ...pages, x1: { ...pages.x1, title: "改" } }), rows(folders))
  expect(changed[0]).toBe(first)
  expect(changed[1]).not.toBe(second)
})

// ステージエントリを引く書庫: 書庫ホームに、ブック b1（ページ p1・バインダ f1 の中の s1・s2）・フォルダ d1（中に外のページ y1 と外のバインダ g1 の中の t1）・
// 外のページ x1。ゴミ箱に、ブック b2・外のページ z1・外のバインダ h1 の中の w1。どこにも入っていないページ n1
function outermostLibrary(): Library {
  const tables = tablesOf([book, other])
  const binder = (id: string, ...pages: string[]): BinderFolder => ({
    folderRole: "binder",
    id,
    title: id,
    pageType: SLIDE,
    lineup: pages.map(p => ({ kind: "page", id: p })),
  })
  const d1: PlainFolder = {
    folderRole: "folder",
    id: "d1",
    title: "フォルダ",
    lineup: [
      { kind: "page", id: "y1" },
      { kind: "binder", id: "g1" },
    ],
  }
  const trashed = { trashed: "2026-01-01T00:00:00.000Z", from: [HOME_ID] }
  const slide = (id: string) => testPage(SLIDE, id, { title: id })
  return {
    pages: {
      ...tables.pages,
      ...Object.fromEntries(["x1", "y1", "z1", "n1"].map(id => [id, drawingPage(id, { title: id })])),
      ...Object.fromEntries(["t1", "w1"].map(id => [id, slide(id)])),
    },
    folders: {
      ...tables.folders,
      d1,
      g1: binder("g1", "t1"),
      h1: binder("h1", "w1"),
      [HOME_ID]: {
        folderRole: "home",
        id: HOME_ID,
        lineup: [
          { kind: "book", id: "b1" },
          { kind: "folder", id: "d1" },
          { kind: "page", id: "x1" },
        ],
      },
      [TRASH_ID]: {
        folderRole: "trash",
        id: TRASH_ID,
        lineup: [
          { kind: "book", id: "b2", ...trashed },
          { kind: "page", id: "z1", ...trashed },
          { kind: "binder", id: "h1", ...trashed },
        ],
      },
    },
  }
}

test("ステージエントリ: ブックとその中の物はブック、ブックの外のバインダとその中のページはバインダ、ブックの外のページはそのページ", () => {
  const library = outermostLibrary()
  expect(outermostOf(library, "b1")).toEqual({ kind: "book", id: "b1" })
  expect(["p1", "f1", "s1"].map(id => outermostOf(library, id))).toEqual(Array(3).fill({ kind: "book", id: "b1" }))
  expect(outermostOf(library, "g1")).toEqual({ kind: "binder", id: "g1" })
  expect(outermostOf(library, "t1")).toEqual({ kind: "binder", id: "g1" })
  expect(outermostOf(library, "x1")).toEqual({ kind: "page", id: "x1" })
  expect(outermostOf(library, "y1")).toEqual({ kind: "page", id: "y1" })
})

test("ステージエントリ: ゴミ箱の中の物も外と同じに引く", () => {
  const library = outermostLibrary()
  expect(outermostOf(library, "b2")).toEqual({ kind: "book", id: "b2" })
  expect(outermostOf(library, "z1")).toEqual({ kind: "page", id: "z1" })
  expect(outermostOf(library, "h1")).toEqual({ kind: "binder", id: "h1" })
  expect(outermostOf(library, "w1")).toEqual({ kind: "binder", id: "h1" })
})

test("ステージエントリ: フォルダ・書庫ホーム・ゴミ箱・表に無い id・どこにも入っていないページは NO_OUTERMOST", () => {
  const library = outermostLibrary()
  expect(["d1", HOME_ID, TRASH_ID, "nothing", "n1"].map(id => outermostOf(library, id))).toEqual(
    Array(5).fill(NO_OUTERMOST),
  )
})

test("変わった行を、ステージエントリの id ごとに分ける。足した行は後の表で引き、書庫ホーム・ゴミ箱・フォルダの行は入れない", () => {
  const was = outermostLibrary()
  const added = drawingPage("new1", { title: "足したページ" })
  const b1 = was.folders.b1 as Extract<Library["folders"][string], { folderRole: "book" }>
  const grown = { ...b1, lineup: [...b1.lineup, { kind: "page" as const, id: "new1" }] }
  const now: Library = { pages: { ...was.pages, new1: added }, folders: { ...was.folders, b1: grown } }
  const changes: TableChanges = {
    pages: { new1: added, x1: was.pages.x1!, y1: REMOVED, t1: was.pages.t1! },
    folders: { b1: grown, d1: was.folders.d1!, [HOME_ID]: was.folders[HOME_ID]! },
  }
  expect(changesByOutermost(was, now, changes)).toEqual({
    b1: { pages: { new1: added }, folders: { b1: grown } },
    x1: { pages: { x1: was.pages.x1! }, folders: {} },
    y1: { pages: { y1: REMOVED }, folders: {} },
    g1: { pages: { t1: was.pages.t1! }, folders: {} },
  })
})
