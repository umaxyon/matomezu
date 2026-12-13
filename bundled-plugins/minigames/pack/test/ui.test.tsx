// ゲームパックの入口: 利用者パネルの［ゲームパック］は、コンテンツエリアを替えずに選ぶダイアログを開く。地雷さがしの初級はタスクボードのまま盤が出て、クロンダイクはゲームパックの画面に出る
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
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

test("打っている途中の卓があるときに始めると先に聞き、［終えて始める］で前の卓を終えて新しく配る。終わった卓は黙って終える", () => {
  const m = renderPack()
  const games = () =>
    Object.values(m.state.getState().records["@umaxyon/minigames:klondike-game"] ?? {}) as {
      id: string
      status: string
    }[]
  const startKlondike = () => {
    fireEvent.click(tile("ゲームパック"))
    fireEvent.click(screen.getByRole("button", { name: /クロンダイク/ }))
    fireEvent.click(screen.getAllByRole("button", { name: "始める" })[0] as HTMLElement)
  }
  startKlondike()
  startKlondike()
  expect(screen.getByText("打っている途中の盤があります。終えて新しく始めますか？")).toBeDefined()
  expect(games()).toHaveLength(1)
  fireEvent.click(screen.getByRole("button", { name: "終えて始める" }))
  expect(
    games()
      .map(g => g.status)
      .sort(),
  ).toEqual(["ended", "playing"])
  // 勝った卓は聞かずに終える
  const playing = games().find(g => g.status === "playing")
  act(() => {
    m.state.setState(s => ({
      records: {
        ...s.records,
        "@umaxyon/minigames:klondike-game": {
          ...s.records["@umaxyon/minigames:klondike-game"],
          [playing?.id ?? ""]: { ...playing, status: "won" },
        },
      },
    }))
  })
  startKlondike()
  expect(
    games()
      .map(g => g.status)
      .sort(),
  ).toEqual(["ended", "ended", "playing"])
})
