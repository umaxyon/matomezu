// 戻せないタイプ（base はクエスチョンのタイプ）: そのバインダとページを作る・変える・完全に消す変わりは画面の履歴に入らない。前の段は残り、ゴミ箱へ動くだけなら当たらない
import { expect, test } from "bun:test"
import { irreversibleRowsIn } from "../../web/src/core/mediator"
import type { Book } from "../../web/src/core/schema/book"
import { BUILTIN } from "../../web/src/plugins"
import { holdsQuestion } from "../../web/src/plugins/base/library/irreversible"
import { QUESTION } from "../../web/src/plugins/page-types/question/question"
import { assemble } from "../../web/src/store/plugin"
import { SLIDE, testBinder, testBook, testPage } from "../lineup"
import { newStore, worldRows } from "../support"

const Q = QUESTION.id
const question = (title: string) => testPage(Q, "p1", { title, orientation: "portrait", question: "x" } as never)
const book = (title = "before") => testBook("b1", "B", [testBinder("q1", "Q", Q, question(title))])

function ready(b: Book) {
  const store = newStore({ books: [b] })
  store.actions.resizeStage("s1", { w: 1400, h: 1000 })
  store.receive({ ...worldRows([b]), settings: {} }, [])
  const now = () => store.state.getState().books.b1 as Book
  const undo = () => store.state.getState().history.b1?.undo.length ?? 0
  return { store, now, undo }
}

test("クエスチョンを消しても画面の履歴の段は増えず、前の段はそのまま戻せる", async () => {
  const { store, now, undo } = ready(book())
  const added = store.actions.perform(
    "@matomezu/base:page-add",
    { type: SLIDE, title: "s", into: { newBinder: "S" } },
    { book: "b1" },
  )
  expect(added.ok).toBe(true)
  await Promise.resolve()
  store.receive({ ...worldRows([now()]), settings: {} }, [])
  expect(undo()).toBe(1)
  expect(store.actions.perform("@matomezu/base:binder-remove", { binder: "q1" }, { book: "b1" }).ok).toBe(true)
  await Promise.resolve()
  store.receive({ ...worldRows([now()]), settings: {} }, [])
  expect(undo()).toBe(1)
  store.actions.command("s1", "@matomezu/base:undo")
  expect(now().lineup.map(e => e.id)).toEqual([])
})

test("同じアクションバルクでクエスチョンを消せば、前に行ったアクションの変更も画面の履歴に入らない", async () => {
  const { store, now, undo } = ready(book())
  store.actions.perform(
    "@matomezu/base:page-add",
    { type: SLIDE, title: "s", into: { newBinder: "S" } },
    { book: "b1" },
  )
  store.actions.perform("@matomezu/base:binder-remove", { binder: "q1" }, { book: "b1" })
  await Promise.resolve()
  store.receive({ ...worldRows([now()]), settings: {} }, [])
  expect(undo()).toBe(0)
})

test("AI がクエスチョンのページを直した変更は、まだ見ていない画面の履歴の段にならない", () => {
  const { store, undo } = ready(book())
  store.receive({ ...worldRows([book("after")]), settings: {} }, [], {
    by: "ai",
    act: "1",
    actions: ["@matomezu/base:page-update"],
  })
  expect(undo()).toBe(0)
})

test("当たる行: 戻せないタイプのバインダを作る・消す行と、そのページを作る・変える・消す行。動くだけ・ほかのタイプは当たらない", () => {
  const catalog = { irreversibleTypes: new Set([Q]) }
  const page = { kind: "page", id: "p1", type: Q }
  const binder = { folderRole: "binder", id: "q1", pageType: Q, lineup: [] }
  const slide = { kind: "page", id: "p2", type: SLIDE }
  expect(
    irreversibleRowsIn(catalog, {
      pages: { p1: { before: "none", after: page as never } },
      folders: { q1: { before: "none", after: binder as never } },
    }),
  ).toEqual(["p1", "q1"])
  expect(irreversibleRowsIn(catalog, { pages: { p1: { before: page as never, after: "none" } }, folders: {} })).toEqual(
    ["p1"],
  )
  expect(
    irreversibleRowsIn(catalog, {
      pages: { p1: { before: page as never, after: { ...page, title: "t" } as never } },
      folders: {},
    }),
  ).toEqual(["p1"])
  // バインダの行の並びが変わるだけ（ほかへ動く）なら当たらない
  expect(
    irreversibleRowsIn(catalog, {
      pages: {},
      folders: { q1: { before: binder as never, after: { ...binder, title: "x" } as never } },
    }),
  ).toEqual([])
  expect(
    irreversibleRowsIn(catalog, { pages: { p2: { before: "none", after: slide as never } }, folders: {} }),
  ).toEqual([])
})

test("追加プラグインは戻せないタイプの決めを持てない（E324）", () => {
  expect(() => assemble([...BUILTIN, { id: "extra", irreversibleTypes: [() => true] } as never])).toThrow(/E324/)
})

test("消す物が戻せないタイプを持つか: 中のバインダも見て、ほかのタイプだけなら持たない", () => {
  const catalog = newStore({ books: [] }).catalog.core
  const library = {
    pages: { p1: { kind: "page", id: "p1", type: Q }, p2: { kind: "page", id: "p2", type: SLIDE } },
    folders: {
      b1: { folderRole: "book", id: "b1", lineup: [{ kind: "binder", id: "q1" }] },
      b2: { folderRole: "book", id: "b2", lineup: [{ kind: "page", id: "p2" }] },
      q1: { folderRole: "binder", id: "q1", pageType: Q, lineup: [{ kind: "page", id: "p1" }] },
    },
  } as never
  expect(holdsQuestion(catalog, library, "b1")).toBe(true)
  expect(holdsQuestion(catalog, library, "q1")).toBe(true)
  expect(holdsQuestion(catalog, library, "p1")).toBe(false)
  expect(holdsQuestion(catalog, library, "b2")).toBe(false)
  expect(holdsQuestion(catalog, library, "none")).toBe(false)
})

test("利用者はクエスチョンのページを 1 枚だけ消せない（バインダごとなら消せる）", () => {
  const two = testBook("b1", "B", [
    testBinder(
      "q1",
      "Q",
      Q,
      question("a"),
      testPage(Q, "p2", { title: "b", orientation: "portrait", question: "y" } as never),
    ),
  ])
  const { store } = ready(two)
  const denied = { ok: false, reason: "denied", permission: "@matomezu/base:question-by-ai" }
  expect(store.actions.perform("@matomezu/base:page-remove", { page: "p2" }, { book: "b1" })).toMatchObject(denied)
  expect(store.actions.perform("@matomezu/base:entry-remove", { entry: "p2" })).toMatchObject(denied)
  expect(store.actions.perform("@matomezu/base:binder-remove", { binder: "q1" }, { book: "b1" }).ok).toBe(true)
})
