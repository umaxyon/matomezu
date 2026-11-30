// 箱のブロックを選ぶ: 箱→ブロックの 2 段。ブロックの並びに焦点があるとき、Delete で選んだブロックを消す
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { pagesOf } from "../../../../web/src/core/book"
import { screenOf } from "../../../../web/src/core/window"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { selectedBlocks, selectsBlock } from "../../../../web/src/plugins/items/box/select"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../../web/src/plugins/ui"
import { createMatomezu } from "../../../../web/src/store/create"
import { MatomezuProvider } from "../../../../web/src/ui/store-context"
import { WindowRoot } from "../../../../web/src/ui/WindowRoot"
import { blocksOf, NEST_BOX } from "../../../boxes"
import { drawingPage, testBook } from "../../../lineup"
import { savedRows, showFirstBook } from "../../../support"

afterEach(cleanup)

test("箱か、その箱のブロックだけを選んでいるときに、ブロックを押せばブロックを選ぶ。何も選んでいない・ほかの物も選んでいる・修飾キーなら選ばない", () => {
  const ids = ["a-b0", "a-b1"]
  expect(selectsBlock(["a"], "a", ids, false)).toBe(true)
  expect(selectsBlock(["a-b1"], "a", ids, false)).toBe(true)
  expect(selectsBlock([], "a", ids, false)).toBe(false)
  expect(selectsBlock(["a", "x"], "a", ids, false)).toBe(false)
  expect(selectsBlock(["a"], "a", ids, true)).toBe(false)
})

test("選んでいる物が 1 つの箱のブロックだけなら、その箱とブロック", () => {
  const page = {
    id: "p1",
    items: [
      { id: "a", item: NEST_BOX, x: 0, y: 0, props: {}, blocks: blocksOf("a", "一", "二") },
      { id: "c", item: NEST_BOX, x: 200, y: 0, props: {}, blocks: blocksOf("c", "三") },
    ],
  }
  expect(selectedBlocks(page as never, ["a-b1"])).toEqual({ box: "a", blocks: ["a-b1"] })
  expect(selectedBlocks(page as never, ["a-b0", "c-b0"])).toBeNull()
  expect(selectedBlocks(page as never, ["a"])).toBeNull()
  expect(selectedBlocks(page as never, [])).toBeNull()
})

function renderBox() {
  const book = testBook("n1", "箱", [
    drawingPage("p1", {
      title: "P",
      items: [{ id: "a", item: NEST_BOX, x: 40, y: 40, w: 200, h: 120, props: {}, blocks: blocksOf("a", "一", "二") }],
    }),
  ])
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: [],
    saved: savedRows([book]),
    lang: "ja",
    plugins: BUILTIN_UI,
  })
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  act(() => store.actions.openBook("s1", "n1"))
  return store
}

test("ブロックを押すと、はじめは箱を選び、もう 1 度押して動かさずに離すとそのブロックを選ぶ。ほかのブロックを押せばそちらへ移る", () => {
  const store = renderBox()
  const selection = () => screenOf(store.state.getState().window).stages[0]!.selection
  const block = (id: string) => document.querySelector<HTMLElement>(`[data-block="${id}"]`)!
  const click = (id: string, pointerId: number, moved = 0) => {
    fireEvent.pointerDown(block(id), { button: 0, pointerId, clientX: 100, clientY: 100 })
    fireEvent.pointerUp(block(id), { button: 0, pointerId, clientX: 100 + moved, clientY: 100 })
  }
  click("a-b0", 1)
  expect(selection()).toEqual(["a"])
  click("a-b0", 2)
  expect(selection()).toEqual(["a-b0"])
  expect(block("a-b0").dataset.selected).toBe("true")
  click("a-b1", 3)
  expect(selection()).toEqual(["a-b1"])
  // 動かしたら（箱を運んだら）ブロックを選ばない
  click("a-b0", 4, 40)
  expect(selection()).not.toEqual(["a-b0"])
})

test("ブロックの並びに焦点があるとき、Delete で選んだブロックを消し、箱を選ぶ", () => {
  const store = renderBox()
  const block = (id: string) => document.querySelector<HTMLElement>(`[data-block="${id}"]`)!
  act(() => store.actions.select("s1", ["a-b1"]))
  const blocks = block("a-b1").parentElement!
  blocks.focus()
  fireEvent.keyDown(blocks, { key: "Delete" })
  const page = pagesOf(store.state.getState().books.n1!)[0]!
  expect((page.items![0] as { blocks: { text: string }[] }).blocks.map(b => b.text)).toEqual(["一"])
  expect(screenOf(store.state.getState().window).stages[0]!.selection).toEqual(["a"])
})
