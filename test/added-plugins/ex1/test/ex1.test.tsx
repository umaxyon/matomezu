import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import {
  BUILTIN_CONTROL_CENTER,
  BUILTIN_UI,
  createMatomezu,
  DEFAULT_LAYOUT,
  MatomezuProvider,
  placeAdded,
  WindowRoot,
} from "matomezu/testing"
import EX1_UI from "../ui"

afterEach(cleanup)

// ビルトインプラグインと ex1 だけで組み、動いている matomezu の画面と同じく、置いてほしい所に足した UI マッピングで描く
const make = () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX1_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  // 最初のブックを窓に出す（ブックが無ければ、何も開かないステージのブックスクリーンを開く）
  if (!instance.actions.showBook(Object.keys(instance.state.getState().books)[0] ?? ""))
    instance.actions.openScreen("@matomezu/base:book-screen", {})
  render(
    <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  return instance
}

test("置いてほしいと書いたボタンがステージの上の行に出て、自分のコマンドとダイアログが働く", () => {
  const instance = make()
  fireEvent.click(screen.getByRole("button", { name: "あいさつする" }))
  expect(screen.getByRole("dialog", { name: "あいさつする" }).textContent).toContain("こんにちは、MATOMEZU")
  // 引数のあるコマンドで言語を変えると、自分の文言も変わる
  fireEvent.click(screen.getByRole("button", { name: "言語を切り替える" }))
  expect(instance.state.getState().lang).toBe("en")
  expect(screen.getByRole("dialog", { name: "Say hello" }).textContent).toContain("Hello, MATOMEZU")
})

test("持ち込んだ言語で、自分の文言もビルトインの文言も訳される", () => {
  const instance = make()
  expect(instance.catalog.core.languages.get("fr")).toBe("Français")
  act(() => {
    instance.actions.command("s1", "ex1:lang", "fr")
  })
  expect(screen.getByRole("button", { name: "Dire bonjour" })).toBeTruthy()
})

test("足した利用者の設定の項目を、利用者は変えられ、自分の見た目で読める", () => {
  const instance = make()
  const name = { "ex1:greeting-name": "taro" }
  expect(instance.actions.perform("@matomezu/base:settings-set", { values: name }).ok).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: "あいさつする" }))
  expect(screen.getByRole("dialog", { name: "あいさつする" }).textContent).toContain("こんにちは、TARO")
  // 形に合わない値は断る
  expect(instance.actions.perform("@matomezu/base:settings-set", { values: { "ex1:greeting-name": "" } }).ok).toBe(
    false,
  )
})

test("右クリックされたアイテムを受け取るコマンドを、そのアイテムのダイアログに渡す", () => {
  const instance = make()
  act(() => {
    instance.actions.command("s1", "ex1:inspect", { item: "a1" })
  })
  expect(screen.getByRole("dialog", { name: "アイテムを調べる" }).textContent).toContain("アイテム a1")
})

test("ビルトインのダイアログを、自分のものに差し替えられる", () => {
  const instance = make()
  act(() => instance.actions.openDialog("s1", "@matomezu/base:settings-dialog", { tab: "page", page: "p1" }))
  expect(screen.getByRole("dialog", { name: "ex1 のページの設定" })).toBeTruthy()
})

test("置いてほしいメニューと、既定のキーが入る", () => {
  const instance = make()
  const layout = placeAdded(DEFAULT_LAYOUT, instance.plugins)
  expect(layout.menus["@matomezu/base:stage-menu"]?.at(-1)).toBe("ex1:hello")
  expect(layout.contextMenus?.["@matomezu/paper:item-context"]?.slice(-2)).toEqual(["-", "ex1:inspect"])
  expect([...instance.catalog.store.keys.values()].map(k => k.binding.command)).toContain("ex1:hello")
})
