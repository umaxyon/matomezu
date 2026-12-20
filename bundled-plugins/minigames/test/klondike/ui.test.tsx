// Klondike table on the game pack screen: pressing a face-up card sends it where it can go, and dragging it puts it on the pile where it is dropped.
// The table is dealt from seed 1: the top card of tableau pile 1 can go on pile 4, and the top card of pile 6 only on pile 5.
// happy-dom has no layout, so the table is laid out for a width of 0 (cards 44 wide with gaps of 8)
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
import type { KlondikeGame } from "../../klondike"
import MINIGAMES_UI from "../../ui"

afterEach(cleanup)

const GAMES = "@umaxyon/minigames:klondike-game"
// Where the layout of width 0 puts tableau pile i (its left) and the row of the tableau (its top)
const pileX = (i: number) => 8 + i * 52
const TABLEAU_TOP = 78

const renderTable = () => {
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
  fireEvent.click(screen.getByRole("button", { name: /クロンダイク/ }))
  fireEvent.click(screen.getAllByRole("button", { name: "始める" })[0] as HTMLElement)
  const game = () => Object.values(m.state.getState().records[GAMES] ?? {})[0] as KlondikeGame
  const perform = m.actions.perform as (id: string, args: object, on?: object) => unknown
  act(() => {
    perform("@umaxyon/minigames:klondike-start", { draw: 1, seed: 1 }, { record: game().id })
  })
  // The table holds the stock, the flipped cards, the 4 foundations and then the 7 tableau piles (each a slot and its cards)
  const table = screen.getByRole("button", { name: "山札をめくる", hidden: true }).parentElement as HTMLElement
  const topOf = (i: number) => {
    const pile = table.children[table.children.length - 7 + i] as HTMLElement
    return pile.lastElementChild as HTMLElement
  }
  return { game, topOf }
}

test("pressing a face-up card moves it to where it can go", () => {
  const { game, topOf } = renderTable()
  const card = game().table.tableau[6]?.up.at(-1)
  const top = topOf(6)
  fireEvent.pointerDown(top, { button: 0, pointerId: 1, clientX: pileX(6) + 10, clientY: TABLEAU_TOP + 40 })
  fireEvent.pointerUp(top, { button: 0, pointerId: 1, clientX: pileX(6) + 10, clientY: TABLEAU_TOP + 40 })
  expect(game().table.tableau[5]?.up.at(-1)).toBe(card as number)
  expect(game().moves).toBe(1)
})

test("dragging a face-up card puts it on the pile where it is dropped", () => {
  const { game, topOf } = renderTable()
  const card = game().table.tableau[1]?.up.at(-1)
  const top = topOf(1)
  const from = { button: 0, pointerId: 1, clientX: pileX(1) + 10, clientY: TABLEAU_TOP + 20 }
  const to = { button: 0, pointerId: 1, clientX: pileX(4) + 10, clientY: TABLEAU_TOP + 20 }
  fireEvent.pointerDown(top, from)
  fireEvent.pointerMove(top, to)
  // While held, the card follows the pointer
  expect(top.style.transform).toBe(`translate(${pileX(4) - pileX(1)}px, 0px)`)
  fireEvent.pointerUp(top, to)
  expect(game().table.tableau[4]?.up.at(-1)).toBe(card as number)
  expect(game().table.tableau[1]?.up).not.toContain(card as number)
})
