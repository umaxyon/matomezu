// キーの受け口（ui/keys.ts）: テキストFormとボタンの中のキーは、その要素が自分で名乗った範囲だけで引き、名乗っていなければテキストForm・ボタンに任せる

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { pagesOf } from "../../web/src/core/book"
import { HOME_ID } from "../../web/src/core/folders"
import { openedEntry } from "../../web/src/core/stage"
import { currentScreen, screenOf } from "../../web/src/core/window"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { createBookIn } from "../../web/src/plugins/base"
import { LIBRARY_PICKED } from "../../web/src/plugins/base/library/state"
import { TOUR_RUN, type TourRun } from "../../web/src/plugins/base/tour-run/state"
import { entriesIn } from "../../web/src/plugins/base/utils/entries-in"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../web/src/plugins/ui"
import { createMatomezu } from "../../web/src/store/create"
import { pluginValueOf, WINDOW_PLACE } from "../../web/src/store/plugin-state"
import { KeyListener } from "../../web/src/ui/keys"
import { MatomezuProvider } from "../../web/src/ui/store-context"
import { showFirstBook } from "../support"

afterEach(cleanup)

test("親の要素だけが範囲を名乗るテキストFormでは Mod+Z をテキストFormに任せ、自分で名乗るテキストFormでは、その範囲の Mod+Z で元に戻す", async () => {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    partial: true,
  })
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <KeyListener />
      <div data-key-scope="@matomezu/base:right-side-panel">
        <textarea aria-label="親が名乗る" />
      </div>
      <textarea aria-label="自分で名乗る" data-key-scope="@matomezu/markdown:source" />
    </MatomezuProvider>,
  )
  act(() => {
    createBookIn(store, "s1", { into: HOME_ID, title: "メモ" })
  })
  const id = openedEntry(screenOf(store.state.getState().window).stages[0]!.opened)!.id
  act(() => {
    store.actions.perform("@matomezu/base:page-add", { type: "@matomezu/drawing:drawing", title: "1" }, { book: id })
  })
  await act(() => Promise.resolve())
  const pages = () => {
    const book = store.state.getState().books[id]
    return book ? pagesOf(book).length : undefined
  }
  expect(pages()).toBe(1)
  expect(fireEvent.keyDown(screen.getByLabelText("親が名乗る"), { key: "z", ctrlKey: true })).toBe(true)
  expect(pages()).toBe(1)
  act(() => {
    expect(fireEvent.keyDown(screen.getByLabelText("自分で名乗る"), { key: "z", ctrlKey: true })).toBe(false)
  })
  expect(pages()).toBe(0)
})

test("焦点のあるボタンの Enter は、ボタンが自分で名乗った範囲だけで引き、引けたら押す動きを止める。親だけが名乗るボタン・キーバインドの無い範囲・Space・引いたコマンドが断る Enter は押す動きに任せる", () => {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    partial: true,
  })
  showFirstBook(store)
  const here = currentScreen(store.state.getState().window).id
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <KeyListener />
      <button type="button" aria-label="自分で名乗る" data-key-scope="@matomezu/base:library-contents" />
      <div data-key-scope="@matomezu/base:library-contents">
        <button type="button" aria-label="親が名乗る" />
      </div>
      <button type="button" aria-label="Enter の無い範囲" data-key-scope="@matomezu/base:right-side-panel" />
    </MatomezuProvider>,
  )
  // fireEvent は、止めたら false を返す
  const press = (label: string, key: string) => fireEvent.keyDown(screen.getByLabelText(label), { key })
  // 書庫の画面で選んでいる行が無ければ、Enter の開くは断る
  expect(press("自分で名乗る", "Enter")).toBe(true)
  act(() => {
    createBookIn(store, "s1", { into: HOME_ID, title: "メモ" })
    const book = entriesIn(store.state.getState().folders, HOME_ID)[0]?.id as string
    store.setPluginState(LIBRARY_PICKED.id, here, book)
  })
  expect(press("自分で名乗る", "Enter")).toBe(false)
  expect(press("親が名乗る", "Enter")).toBe(true)
  expect(press("Enter の無い範囲", "Enter")).toBe(true)
  expect(press("自分で名乗る", " ")).toBe(true)
})

test("キーを外へ渡さない要素（data-key-stop）の中では、その要素までに名乗った範囲だけで引き、外の範囲は引かない（ツアーの → で次へ・Escape で終えるかを聞く。外の郵便箱の ↓ は引かない）", () => {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    partial: true,
  })
  showFirstBook(store)
  const run = {
    key: "k",
    spots: [{ text: "一" }, { text: "二" }, { text: "三" }],
    at: 0,
    seen: 1,
    asking: false,
  } as unknown as TourRun
  store.setPluginState(TOUR_RUN.id, WINDOW_PLACE, run)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <KeyListener />
      <div data-key-scope="@matomezu/base:mailbox">
        <input type="checkbox" aria-label="郵便箱の中" />
        <div data-key-scope="@matomezu/base:tour" data-key-stop="">
          <input type="checkbox" aria-label="ツアーの中" />
        </div>
      </div>
    </MatomezuProvider>,
  )
  const press = (label: string, key: string) => fireEvent.keyDown(screen.getByLabelText(label), { key })
  const at = () => (pluginValueOf(store.state.getState().pluginValues, WINDOW_PLACE, TOUR_RUN) as TourRun).at
  expect(press("ツアーの中", "ArrowRight")).toBe(false)
  expect(at()).toBe(1)
  expect(press("ツアーの中", "ArrowLeft")).toBe(false)
  expect(press("ツアーの中", "ArrowLeft")).toBe(false)
  expect(at()).toBe(0)
  expect(press("郵便箱の中", "ArrowDown")).toBe(false)
  expect(press("ツアーの中", "ArrowDown")).toBe(true)
  expect(press("ツアーの中", "Escape")).toBe(false)
  expect((pluginValueOf(store.state.getState().pluginValues, WINDOW_PLACE, TOUR_RUN) as TourRun).asking).toBe(true)
})
