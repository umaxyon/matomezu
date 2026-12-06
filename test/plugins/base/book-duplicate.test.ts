// 書庫の entry-duplicate でブックを写す: 中のページ・バインダ・参照エントリを新しい id で写し（参照は同じ先を指す）、ロックは写さず、元のすぐ後ろに番号付きの名前で置く。
// 複製できないページ・見えない所を指す参照エントリを持つブックは断る。書庫の Ctrl+Z の 1 段で、写しのブックごと消える

import { expect, test } from "bun:test"
import { HOME_ID, TRASH_ID } from "../../../web/src/core/folders"
import { LIBRARY_HISTORY } from "../../../web/src/core/history"
import { idInText } from "../../../web/src/core/id-in-text"
import type { Book } from "../../../web/src/core/schema/book"
import { libraryRevertArgs } from "../../../web/src/plugins/base/library/revert"
import { DRAWING, SLIDE } from "../../lineup"
import { newStore } from "../../support"

function setup() {
  const store = newStore({ now: () => "2026-12-06T01:00:00.000Z" })
  const perform = store.actions.perform as (
    id: string,
    args: unknown,
    on?: unknown,
  ) => { ok: boolean; result?: unknown; detail?: string }
  const state = () => store.state.getState()
  const must = (id: string, args: unknown, on?: unknown) => {
    const done = perform(id, args, on)
    if (!done.ok) throw new Error(`${id}: ${JSON.stringify(done)}`)
    return done.result as Record<string, string>
  }
  // 書庫ホームに、描くページ・スライドのバインダ・p1 を指す参照エントリを持つ、ロックしたブック「元」を作る
  const source = () => {
    const { book } = must("@matomezu/base:book-create", {
      into: HOME_ID,
      title: "元",
      page: { type: DRAWING, title: "絵" },
    })
    must("@matomezu/base:page-add", { type: SLIDE, title: "表紙", into: { newBinder: "スライド" } }, { book })
    must("@matomezu/base:reference-add", { of: { kind: "page", id: "p1" } }, { book })
    must("@matomezu/base:book-lock", {}, { book })
    return book as string
  }
  const lineup = (id: string) => state().folders[id]?.lineup.map(r => r.id) ?? []
  const bookOf = (id: string) => state().books[id] as Book | undefined
  return { store, perform, must, state, source, lineup, bookOf }
}

test("ブックを写すと、中身を新しい id で写し、参照エントリは同じ先を指し、ロックは写さず、元のすぐ後ろに番号付きの名前で置く", () => {
  const { must, source, lineup, bookOf, state } = setup()
  const book = source()
  const { entry: copy } = must("@matomezu/base:entry-duplicate", { entry: book })
  const home = lineup(HOME_ID)
  expect(home[home.indexOf(book) + 1]).toBe(copy)
  const was = bookOf(book) as Book
  const made = bookOf(copy as string) as Book
  expect(made.title).toBe("元 2")
  expect(made.locked).toBeUndefined()
  expect(made.lineup.map(e => e.kind)).toEqual(was.lineup.map(e => e.kind))
  const ids = (b: Book) => b.lineup.flatMap(e => (e.kind === "binder" ? [e.id, ...e.lineup.map(p => p.id)] : [e.id]))
  for (const id of ids(made)) expect(ids(was)).not.toContain(id)
  expect(made.lineup.find(e => e.kind === "reference")).toMatchObject({ of: { kind: "page", id: "p1" } })
  const binder = made.lineup.find(e => e.kind === "binder")
  expect(binder?.kind === "binder" && binder.lineup.map(p => p.title)).toEqual(["表紙"])
  expect(state().folders[copy as string]?.folderRole).toBe("book")
})

test("中の参照エントリの指す先がゴミ箱に居るブックは、写さずに断る", () => {
  const { store, state, perform, must, source, lineup } = setup()
  const book = source()
  must("@matomezu/base:entry-trash", { entry: "b1" })
  const before = lineup(HOME_ID)
  const done = perform("@matomezu/base:entry-duplicate", { entry: book })
  expect(done).toMatchObject({
    ok: false,
    detail: `entry: book ${idInText(book)} holds a reference to page ${idInText("p1")}, which is in the trash, cannot be read or cannot be referred to`,
  })
  expect(lineup(HOME_ID)).toEqual(before)
  expect(lineup(TRASH_ID)).toContain("b1")
  // 書庫の右クリックの「複製」は、断られた訳をトーストで知らせる
  const center = state().window.screens.find(sc => sc.stages === undefined)?.id as string
  store.actions.command(center, "@matomezu/base:library-entry-duplicate", { entry: book })
  expect(state().toasts.at(-1)).toMatchObject({
    kind: "warn",
    message: "@matomezu/base:Has a reference to something in the trash or unreadable",
  })
})

test("写したブックは、書庫の Ctrl+Z の 1 段で、中身ごと消える", async () => {
  const { store, perform, must, source, lineup, state } = setup()
  const book = source()
  await Promise.resolve()
  const { entry: copy } = must("@matomezu/base:entry-duplicate", { entry: book })
  await Promise.resolve()
  const pages = (state().books[copy as string] as Book).lineup.map(e => e.id)
  const step = state().history[LIBRARY_HISTORY]?.undo.at(-1)
  if (!step) throw new Error("no step")
  expect(perform("@matomezu/base:library-revert", libraryRevertArgs(step, "before"))).toMatchObject({ ok: true })
  store.actions.moveHistory(LIBRARY_HISTORY, "undo")
  expect(lineup(HOME_ID)).not.toContain(copy)
  expect(state().folders[copy as string]).toBeUndefined()
  for (const p of pages) expect(state().pages[p]).toBeUndefined()
})
