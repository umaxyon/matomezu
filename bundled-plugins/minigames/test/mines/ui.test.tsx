// Mines board on the game pack screen (expert): when the game is lost or won, the result is shown over the board with [Again];
// pressing the picture hides it to see the board, and [Again] starts the game again on the same board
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
import type { MinesGame } from "../../mines"
import { neighbors, placeMines } from "../../mines/game/rules"
import MINIGAMES_UI from "../../ui"
import { newBoard } from "./board"

afterEach(cleanup)

const GAMES = "@umaxyon/minigames:mines-game"
const OPEN = "@umaxyon/minigames:mines-open"

const renderBoard = () => {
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
  const panel = screen.getByRole("button", { name: "全体設定", hidden: true }).closest("section") as HTMLElement
  fireEvent.click(within(panel).getByRole("button", { name: "ゲームパック", hidden: true }))
  fireEvent.click(screen.getByRole("button", { name: /地雷さがし/ }))
  fireEvent.click(screen.getAllByRole("button", { name: "始める" })[2] as HTMLElement)
  const game = () => Object.values(m.state.getState().records[GAMES] ?? {})[0] as MinesGame
  const perform = m.actions.perform as (id: string, args: object, on?: object) => unknown
  // Open the first square in the middle; the mines are laid from the seed around it
  const g = game()
  const first = Math.floor(g.h / 2) * g.w + Math.floor(g.w / 2)
  const at = (i: number) => ({ x: i % g.w, y: Math.floor(i / g.w) })
  act(() => {
    perform(OPEN, at(first), { record: g.id })
  })
  const mines = placeMines(newBoard(g.w, g.h, g.count), first, g.seed)
  const open = (i: number) =>
    act(() => {
      perform(OPEN, at(i), { record: g.id })
    })
  return { game, mines, open }
}

test("a lost game shows the result over the board, and [Again] starts again on the same board", () => {
  const { game, mines, open } = renderBoard()
  const id = game().id
  expect(screen.queryByText("ドカン！")).toBeNull()
  open(mines[0] as number)
  expect(game().status).toBe("lost")
  expect(screen.getByText("ドカン！")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "もう一度" }))
  expect(game().status).toBe("playing")
  expect(game().id).toBe(id)
  expect(screen.queryByText("ドカン！")).toBeNull()
})

test("pressing the result hides it to see the board", () => {
  const { game, mines, open } = renderBoard()
  open(mines[0] as number)
  fireEvent.click(screen.getByText("ドカン！"))
  expect(screen.queryByText("ドカン！")).toBeNull()
  expect(game().status).toBe("lost")
})

test("pressing a number opens the squares around it once the flags around it are as many, and does nothing before", () => {
  const { game, mines } = renderBoard()
  const g = game()
  const board = newBoard(g.w, g.h, g.count)
  const mined = new Set(mines)
  const cell = (i: number) =>
    document.querySelectorAll<HTMLButtonElement>("button[data-closed]")[i] as HTMLButtonElement
  const around = (i: number, c: string) => neighbors(board, i).filter(n => game().cells[n] === c)
  expect(document.querySelectorAll("button[data-closed]").length).toBe(g.w * g.h)
  // A number with a closed square without a mine around it
  const number = [...g.cells].findIndex((c, i) => /[1-8]/.test(c) && around(i, ".").some(n => !mined.has(n)))
  expect(number).toBeGreaterThanOrEqual(0)
  const safe = around(number, ".").filter(n => !mined.has(n))
  const before = game().cells
  fireEvent.click(cell(number))
  expect(game().cells).toBe(before)
  fireEvent.contextMenu(cell(number))
  expect(game().cells).toBe(before)
  for (const n of around(number, ".").filter(n => mined.has(n))) fireEvent.contextMenu(cell(n))
  fireEvent.click(cell(number))
  expect(game().status).toBe("playing")
  for (const n of safe) expect(game().cells[n]).toMatch(/[0-8]/)
  // A square with no mines around it has nothing to open
  expect(cell(game().cells.indexOf("0")).disabled).toBe(true)
})

test("a won game shows the cleared result with the time", () => {
  const { game, mines, open } = renderBoard()
  const g = game()
  const skip = new Set(mines)
  for (let i = 0; i < g.w * g.h && game().status === "playing"; i++)
    if (!skip.has(i) && game().cells[i] === ".") open(i)
  expect(game().status).toBe("won")
  const result = screen.getByText("クリア！").parentElement as HTMLElement
  expect(within(result).getByText(/^⏱ \d+:\d\d$/)).toBeTruthy()
  expect(within(result).getByRole("button", { name: "もう一度" })).toBeTruthy()
}, 60_000)

test("the beginner card is only in the working lane of the top board, and follows it to another lane", () => {
  const m = createMatomezu({
    plugins: BUILTIN_UI,
    added: [MINIGAMES_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  const perform = m.actions.perform as (id: string, args: object, on?: object) => unknown
  perform("@matomezu/taskboard:project-add", { name: "P" })
  perform("@umaxyon/minigames:mines-start", { place: "card", level: "beginner", w: 8, h: 8, count: 8, seed: 1 })
  const project = () =>
    Object.values(m.state.getState().records["@matomezu/taskboard:project"] ?? {})[0] as {
      id: string
      workingLane?: string
      lanes: { kind: string; id?: string }[]
    }
  render(
    <MatomezuProvider instance={m} layout={placeAdded(DEFAULT_LAYOUT, m.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  fireEvent.click(screen.getAllByRole("button", { name: "プロジェクト", hidden: true })[0] as HTMLElement)
  const lanesWithCard = () =>
    [...document.querySelectorAll<HTMLElement>("[data-lane]")]
      .filter(l => l.querySelector("[data-closed]"))
      .map(l => l.dataset.lane)
  expect(lanesWithCard()).toEqual([project().workingLane])
  const other = project().lanes.find(l => l.kind === "lane" && l.id !== project().workingLane)?.id
  act(() => {
    perform("@matomezu/taskboard:project-update", { workingLane: other }, { record: project().id })
  })
  expect(lanesWithCard()).toEqual([other])
})
