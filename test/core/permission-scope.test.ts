// 許可スコープ（core/def/permission-scope.ts の scopeOf・pageScopeOf・libraryScopeOf）: アクションの宣言から、引数での所と、一覧が対象なら変えるブックとブックを作るかを出す
import { expect, test } from "bun:test"
import { libraryScopeOf, pageScopeOf, scopeOf } from "../../web/src/core/def/permission-scope"
import type { Library } from "../../web/src/core/folders"
import { CORE_CATALOG } from "../support"

// 空の書庫（backyardPage でない形は、書庫を見ない）
const NO_LIBRARY: Library = { pages: {}, folders: {} }
// 空の並び（関数でない形は、並びを見ない）
const NO_LINEUP = { lineup: [] }

test("許可スコープから所を出す: book は所なし、引数の名前はその値、関数はその返り値、無ければ分からない", () => {
  const args = { page: "p1", list: "k1", items: ["a", "b"] }
  expect(scopeOf("book", args, NO_LINEUP)).toEqual({})
  expect(scopeOf({ page: "page" }, args, NO_LINEUP)).toEqual({ page: "p1" })
  expect(scopeOf(() => ({ page: "p9" }), args, NO_LINEUP)).toEqual({ page: "p9" })
  expect(scopeOf(undefined, args, NO_LINEUP)).toBeUndefined()
  const lineup = { lineup: [{ kind: "page" as const, id: "p2", type: "@x:t", title: "", paper: "@x:a4" }] }
  expect(scopeOf((_: unknown, book) => ({ page: book.lineup[0]?.id ?? "" }), args, lineup as never)).toEqual({
    page: "p2",
  })
})

test("ページが対象の許可スコープから所を出す: page は宛先のページ全体、item・items は引数の名前の値、関数はその返り値の物。無ければページ全体", () => {
  const args = { list: "k1", items: ["a", "b"] }
  expect(pageScopeOf("page", "p1", args)).toEqual({ page: "p1" })
  expect(pageScopeOf({ item: "list" }, "p1", args)).toEqual({ page: "p1", ids: ["k1"] })
  expect(pageScopeOf({ items: "items" }, "p1", args)).toEqual({ page: "p1", ids: ["a", "b"] })
  expect(pageScopeOf(() => ["z"], "p1", args)).toEqual({ page: "p1", ids: ["z"] })
  expect(pageScopeOf(undefined, "p1", args)).toEqual({ page: "p1" })
})

test("エントリ（entry）と作るページのタイプ（creates）は、引数の名前の値を所にする", () => {
  expect(scopeOf({ entry: "page" }, { page: "p1", index: 0 }, NO_LINEUP)).toEqual({ entries: ["p1"] })
  expect(scopeOf({ entry: "binder" }, { binder: "f1" }, NO_LINEUP)).toEqual({ entries: ["f1"] })
  expect(scopeOf({ creates: "type" }, { type: "@x:t" }, NO_LINEUP)).toEqual({ creates: "@x:t" })
})

test("book・books の引数の名前から変えるブックを出し、where に all-pages を書けばブックの全部を変える。文字でない値は外す", () => {
  expect(libraryScopeOf({ book: "book" }, { book: "b1" }, CORE_CATALOG, NO_LIBRARY)).toEqual({
    books: [{ book: "b1", where: {} }],
    creates: [],
  })
  expect(libraryScopeOf({ book: "book", where: "all-pages" }, { book: "b1" }, CORE_CATALOG, NO_LIBRARY)).toEqual({
    books: [{ book: "b1", where: { allPages: true } }],
    creates: [],
  })
  expect(libraryScopeOf({ books: "books" }, { books: ["b1", 2, "b3"] }, CORE_CATALOG, NO_LIBRARY)).toEqual({
    books: [
      { book: "b1", where: {} },
      { book: "b3", where: {} },
    ],
    creates: [],
  })
  expect(libraryScopeOf({ book: "book" }, { book: 1 }, CORE_CATALOG, NO_LIBRARY)).toEqual({ books: [], creates: [] })
})

test("create はブックを作ると出す。関数はそのまま返し、unknown と書かないアクションは分からない（null）", () => {
  expect(libraryScopeOf("create", { title: "x" }, CORE_CATALOG, NO_LIBRARY)).toEqual({
    books: [],
    creates: [{ kind: "book" }],
  })
  const targets = { books: [{ book: "b9", where: {} }], creates: [] }
  expect(libraryScopeOf(() => targets, {}, CORE_CATALOG, NO_LIBRARY)).toBe(targets)
  // 関数は、機能台帳も受ける
  expect(
    libraryScopeOf((_args, catalog) => (catalog === CORE_CATALOG ? targets : null!), {}, CORE_CATALOG, NO_LIBRARY),
  ).toBe(targets)
  expect(libraryScopeOf("unknown", {}, CORE_CATALOG, NO_LIBRARY)).toBeNull()
  expect(libraryScopeOf(undefined, {}, CORE_CATALOG, NO_LIBRARY)).toBeNull()
})
