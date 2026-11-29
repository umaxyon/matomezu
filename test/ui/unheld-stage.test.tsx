// 開いている物の中身が届くまで、ステージは中身を描かず、ページタブなどステージの中身のほかも出さない

import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import { pageMetaRowOf } from "../../web/src/core/folders"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../web/src/plugins/ui"
import { createMatomezu } from "../../web/src/store/create"
import { MatomezuProvider } from "../../web/src/ui/store-context"
import { WindowRoot } from "../../web/src/ui/WindowRoot"
import { SAMPLE_BOOKS } from "../sample-books"
import { sequence, showFirstBook } from "../support"

afterEach(cleanup)

const options = {
  plugins: BUILTIN_UI,
  partial: true,
  controlCenter: BUILTIN_CONTROL_CENTER,
  lang: "ja",
  newId: sequence(),
} as const

// 最初のブック b1 を開いた窓。held でなければ、b1 のページの中身を持っていない窓にする
function shownWindow(held: boolean) {
  const full = createMatomezu({ ...options, books: SAMPLE_BOOKS })
  showFirstBook(full)
  const now = full.state.getState()
  const book = now.folders.b1
  if (held || book?.folderRole !== "book") return full
  const ids = new Set(book.lineup.map(r => r.id))
  const pages = Object.fromEntries(
    Object.entries(now.pages).map(([id, row]) => [id, ids.has(id) ? pageMetaRowOf(row) : row]),
  )
  const { b1: _, ...books } = now.books
  return createMatomezu({ ...options, initial: { ...now, pages, books } })
}

const drawn = (held: boolean) => {
  const instance = shownWindow(held)
  render(
    <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const stage = document.querySelector("[data-stage='s1']")
  return { stage: stage?.childElementCount ?? null, tabs: document.querySelectorAll("[data-page-tabs]").length }
}

test("中身を持っていないブックを開いたステージは、ステージだけを出し、中身とページタブを描かない", () => {
  const held = drawn(true)
  expect(held.stage).toBeGreaterThan(0)
  expect(held.tabs).toBeGreaterThan(0)
  cleanup()
  expect(drawn(false)).toEqual({ stage: 0, tabs: 0 })
})
