// Entry of the game pack: [Game pack] on the user panel opens the choosing dialog without changing the content area. Mines beginner shows its board while the task board stays, and klondike shows on the game pack screen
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

const renderPack = (lang: "ja" | "en" = "ja") => {
  const m = createMatomezu({
    plugins: BUILTIN_UI,
    added: [MINIGAMES_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang,
  })
  render(
    <MatomezuProvider instance={m} layout={placeAdded(DEFAULT_LAYOUT, m.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  return m
}
// A button in the user panel (the panel with the gear of the global settings)
const tile = (name: string) => {
  const panel = screen.getByRole("button", { name: "全体設定", hidden: true }).closest("section")
  if (!(panel instanceof HTMLElement)) throw new Error("no user panel")
  return within(panel).getByRole("button", { name, hidden: true })
}

test("[Game pack] opens the choosing dialog without changing the screen", () => {
  renderPack()
  expect(tile("プロジェクト").getAttribute("aria-pressed")).toBe("true")
  fireEvent.click(tile("ゲームパック"))
  expect(screen.getByText("ゲームを選ぶ")).toBeTruthy()
  expect(tile("プロジェクト").getAttribute("aria-pressed")).toBe("true")
  expect(tile("ゲームパック").getAttribute("aria-pressed")).toBe("false")
})

test("starting mines beginner makes a beginner board while the project screen stays", () => {
  const m = renderPack()
  fireEvent.click(tile("ゲームパック"))
  fireEvent.click(screen.getByRole("button", { name: /地雷さがし/ }))
  fireEvent.click(screen.getAllByRole("button", { name: "始める" })[0] as HTMLElement)
  const games = Object.values(m.state.getState().records["@umaxyon/minigames:mines-game"] ?? {}) as { place: string }[]
  expect(games.map(g => g.place)).toEqual(["card"])
  expect(tile("プロジェクト").getAttribute("aria-pressed")).toBe("true")
})

test("starting klondike with 1 card at a time makes a table and switches to the game pack screen", () => {
  const m = renderPack()
  fireEvent.click(tile("ゲームパック"))
  fireEvent.click(screen.getByRole("button", { name: /クロンダイク/ }))
  fireEvent.click(screen.getAllByRole("button", { name: "始める" })[0] as HTMLElement)
  const games = Object.values(m.state.getState().records["@umaxyon/minigames:klondike-game"] ?? {}) as {
    draw: number
  }[]
  expect(games.map(g => g.draw)).toEqual([1])
  expect(screen.queryByText("ゲームを選ぶ")).toBeNull()
  expect(tile("ゲームパック").getAttribute("aria-pressed")).toBe("true")
})

test("[Reversi] opens the dialog to choose players without changing the screen, and starting switches to the game pack screen", () => {
  const m = renderPack()
  fireEvent.click(tile("ゲームパック"))
  fireEvent.click(screen.getByRole("button", { name: /リバーシ/ }))
  expect(screen.getByText("選手を選ぶ")).toBeTruthy()
  expect(screen.queryByText("ゲームを選ぶ")).toBeNull()
  expect(tile("プロジェクト").getAttribute("aria-pressed")).toBe("true")
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "開始" }))
  expect(Object.values(m.state.getState().records["@umaxyon/minigames:reversi-game"] ?? {})).toHaveLength(1)
  expect(tile("ゲームパック").getAttribute("aria-pressed")).toBe("true")
  expect(screen.queryByRole("dialog")).toBeNull()
})

test("without a user name, the turn of the user is told as [Your turn]", () => {
  const m = renderPack("en")
  const perform = m.actions.perform as (id: string, args: object) => unknown
  act(() => {
    perform("@umaxyon/minigames:reversi-start", { players: [{ kind: "user" }, { kind: "user" }] })
  })
  fireEvent.click(screen.getByRole("button", { name: "Game pack", hidden: true }))
  expect(screen.getByText("Your turn")).toBeTruthy()
})

test("while a table is left on the game pack screen, [Game pack] goes back to it without the dialog, and after ending it the dialog opens", () => {
  renderPack()
  fireEvent.click(tile("ゲームパック"))
  fireEvent.click(screen.getByRole("button", { name: /クロンダイク/ }))
  fireEvent.click(screen.getAllByRole("button", { name: "始める" })[0] as HTMLElement)
  fireEvent.click(tile("書庫"))
  expect(tile("ゲームパック").getAttribute("aria-pressed")).toBe("false")
  fireEvent.click(tile("ゲームパック"))
  expect(screen.queryByText("ゲームを選ぶ")).toBeNull()
  expect(tile("ゲームパック").getAttribute("aria-pressed")).toBe("true")
  fireEvent.click(screen.getByRole("button", { name: "この盤を閉じる" }))
  fireEvent.click(tile("書庫"))
  fireEvent.click(tile("ゲームパック"))
  expect(screen.getByText("ゲームを選ぶ")).toBeTruthy()
})

test("starting in the same place when a lost board exists ends the previous board", () => {
  const m = renderPack()
  const perform = m.actions.perform as (id: string, args: object, on?: object) => { ok: boolean; result?: unknown }
  const started = perform("@umaxyon/minigames:mines-start", {
    place: "card",
    level: "beginner",
    w: 10,
    h: 10,
    count: 10,
    seed: 1,
  })
  const id = (started.result as { game: string }).game
  const on = { record: id }
  perform("@umaxyon/minigames:mines-open", { x: 0, y: 0 }, on)
  const games = () =>
    Object.values(m.state.getState().records["@umaxyon/minigames:mines-game"] ?? {}) as {
      status: string
      mines?: number[]
    }[]
  const mine = games()[0]?.mines?.[0] ?? 0
  act(() => {
    perform("@umaxyon/minigames:mines-open", { x: mine % 10, y: Math.floor(mine / 10) }, on)
  })
  expect(games()[0]?.status).toBe("lost")
  fireEvent.click(tile("ゲームパック"))
  fireEvent.click(screen.getByRole("button", { name: /地雷さがし/ }))
  fireEvent.click(screen.getAllByRole("button", { name: "始める" })[0] as HTMLElement)
  expect(
    games()
      .map(g => g.status)
      .sort(),
  ).toEqual(["ended", "playing"])
})
