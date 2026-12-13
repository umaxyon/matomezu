// ゲームパックの入口: 利用者パネルの［ゲームパック］は、コンテンツエリアを替えずに選ぶダイアログを開く。地雷さがしの初級はタスクボードのまま盤が出て、クロンダイクはゲームパックの画面に出る
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import {
  BUILTIN_CONTROL_CENTER,
  BUILTIN_UI,
  createMatomezu,
  DEFAULT_LAYOUT,
  MatomezuProvider,
  placeAdded,
  WindowRoot,
} from "matomezu/testing"
import MINIGAMES_UI from "../../ui"

afterEach(cleanup)

const renderPack = () => {
  const m = createMatomezu({
    plugins: BUILTIN_UI,
    added: [MINIGAMES_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  render(
    <MatomezuProvider instance={m} layout={placeAdded(DEFAULT_LAYOUT, m.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  return m
}
// 利用者パネル（全体設定の歯車のあるパネル）の中のボタン
const tile = (name: string) => {
  const panel = screen.getByRole("button", { name: "全体設定", hidden: true }).closest("section")
  if (!(panel instanceof HTMLElement)) throw new Error("no user panel")
  return within(panel).getByRole("button", { name, hidden: true })
}

test("［ゲームパック］は画面を替えずに選ぶダイアログを開く", () => {
  renderPack()
  expect(tile("プロジェクト").getAttribute("aria-pressed")).toBe("true")
  fireEvent.click(tile("ゲームパック"))
  expect(screen.getByText("ゲームを選ぶ")).toBeTruthy()
  expect(tile("プロジェクト").getAttribute("aria-pressed")).toBe("true")
  expect(tile("ゲームパック").getAttribute("aria-pressed")).toBe("false")
})

test("地雷さがしの初級を始めると、プロジェクトの画面のまま初級の盤ができる", () => {
  const m = renderPack()
  fireEvent.click(tile("ゲームパック"))
  fireEvent.click(screen.getByRole("button", { name: /地雷さがし/ }))
  fireEvent.click(screen.getAllByRole("button", { name: "始める" })[0] as HTMLElement)
  const games = Object.values(m.state.getState().records["@umaxyon/minigames:mines-game"] ?? {}) as { place: string }[]
  expect(games.map(g => g.place)).toEqual(["card"])
  expect(tile("プロジェクト").getAttribute("aria-pressed")).toBe("true")
})

test("クロンダイクを 1 枚ずつで始めると、卓ができてゲームパックの画面に替わる", () => {
  const m = renderPack()
  fireEvent.click(tile("ゲームパック"))
  fireEvent.click(screen.getByRole("button", { name: /クロンダイク/ }))
  fireEvent.click(screen.getAllByRole("button", { name: "始める" })[0] as HTMLElement)
  const games = Object.values(m.state.getState().records["@umaxyon/minigames:klondike-game"] ?? {}) as {
    draw: number
  }[]
  expect(games.map(g => g.draw)).toEqual([1])
  expect(tile("ゲームパック").getAttribute("aria-pressed")).toBe("true")
})
