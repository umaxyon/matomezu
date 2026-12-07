// プラグインに渡す並び（store/shown-state.ts）: プラグインが読む状態とコマンドの文脈の、書庫の並びとブックの並びに、隠しページが出ない
import { expect, test } from "bun:test"
import { USER } from "../../web/src/core/actor"
import { NO_CONTROL_CENTER } from "../../web/src/core/def/action"
import type { Book } from "../../web/src/core/schema/book"
import { commandContext } from "../../web/src/store/commands"
import { shownStateOf } from "../../web/src/store/shown-state"
import type { MatomezuState } from "../../web/src/store/state"
import { CORE_CATALOG, newStore } from "../support"

// 状態 state の、ブック book の並びの直下のページ page を隠しページにした状態（ブックの並びとページの表の両方）
function withHidden(state: MatomezuState, book: string, page: string): MatomezuState {
  const b = state.books[book]!
  const lineup = b.lineup.map(e => (e.kind === "page" && e.id === page ? { ...e, hidden: true as const } : e))
  const row = state.pages[page]
  return {
    ...state,
    books: { ...state.books, [book]: { ...b, lineup } },
    pages: row ? { ...state.pages, [page]: { ...row, hidden: true as const } } : state.pages,
  }
}

const ids = (lineup: readonly { id: string }[]) => lineup.map(e => e.id)

test("プラグインに渡す並び（状態・コマンドの文脈）は、隠しページを除く", () => {
  const state = newStore().state.getState()
  const command = "@matomezu/base:stage-split"
  const before = commandContext(CORE_CATALOG, NO_CONTROL_CENTER, USER, state, "s1", command)!
  const book = before.book as Book
  const hidden = [...book.lineup].reverse().find(e => e.kind === "page")!.id
  const hiding = withHidden(state, book.id, hidden)
  // 隠しページが無ければ、状態はそのまま
  expect(shownStateOf(state)).toBe(state)
  const shown = shownStateOf(hiding)
  expect([ids(shown.books[book.id]!.lineup), ids(shown.folders[book.id]!.lineup)]).toEqual([
    ids(book.lineup).filter(id => id !== hidden),
    ids(state.folders[book.id]!.lineup).filter(id => id !== hidden),
  ])
  const ctx = commandContext(CORE_CATALOG, NO_CONTROL_CENTER, USER, hiding, "s1", command)!
  expect(ids((ctx.book as Book).lineup)).not.toContain(hidden)
  expect(ids(ctx.folders[book.id]!.lineup)).not.toContain(hidden)
})
