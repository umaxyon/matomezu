// 箱のブロックを選ぶ: 箱→ブロックの 2 段。ブロックの並びに焦点があるとき、Delete で選んだブロックを消す
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { pagesOf } from "../../../../web/src/core/book"
import { screenOf } from "../../../../web/src/core/window"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { decoratedAll } from "../../../../web/src/plugins/items/box/commands"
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

test("箱だけを選ぶと箱のバー、ブロックを 1 つ選ぶとブロックのバーが立つ。バーから縦の位置・横の寄せ・太字を変える", () => {
  const store = renderBox()
  const item = () =>
    pagesOf(store.state.getState().books.n1!)[0]!.items![0] as {
      props: { vAlign?: string }
      blocks: { text: string; align: string }[]
    }
  const bar = (label: string) => document.querySelector<HTMLElement>(`[role="toolbar"][aria-label="${label}"]`)
  const press = (root: HTMLElement, label: string) =>
    fireEvent.click(root.querySelector<HTMLElement>(`[aria-label="${label}"]`)!)
  const choose = (root: HTMLElement, label: string, option: string) => {
    press(root, label)
    const menu = root.querySelector<HTMLElement>(`[role="menu"][aria-label="${label}"]`)!
    fireEvent.click([...menu.querySelectorAll<HTMLElement>("button")].find(b => b.textContent === option)!)
  }
  act(() => store.actions.select("s1", ["a"]))
  expect(bar("ブロックを変える")).toBeNull()
  choose(bar("ボックスを変える")!, "縦の位置", "下")
  expect(item().props.vAlign).toBe("bottom")

  act(() => store.actions.select("s1", ["a-b1"]))
  expect(bar("ボックスを変える")).toBeNull()
  choose(bar("ブロックを変える")!, "横の寄せ", "右")
  press(bar("ブロックを変える")!, "太字")
  expect(item().blocks[1]).toMatchObject({ text: "**二**", align: "right" })
})

test("ブロックの字の全部に装飾を付ける。全部にもう付いていれば外し、違う色なら替える", () => {
  expect(decoratedAll("一**二**", { bold: true })).toBe("**一二**")
  expect(decoratedAll("**一二**", { bold: true })).toBe("一二")
  expect(decoratedAll("一\n二", { color: "@matomezu/base:red" })).toBe("{red:一}\n{red:二}")
  expect(decoratedAll("{red:一二}", { color: "@matomezu/base:red" })).toBe("一二")
  expect(decoratedAll("{red:一二}", { color: null })).toBe("一二")
})

test("ブロックを 1 つ選ぶと列の端につまみが出て、ドラッグして離すと幅を書き、中いっぱいまで戻すと幅を消す", () => {
  const store = renderBox()
  const block = () =>
    (pagesOf(store.state.getState().books.n1!)[0]!.items![0] as { blocks: { width?: number }[] }).blocks[1]!
  const grip = () => document.querySelector<HTMLElement>('[data-block="a-b1"] [data-block-grip="right"]')
  expect(grip()).toBeNull()
  act(() => store.actions.select("s1", ["a-b1"]))
  expect(document.querySelector('[data-block="a-b1"] [data-block-grip="left"]')).toBeNull()
  const drag = (dx: number) => {
    fireEvent.pointerDown(grip()!, { button: 0, pointerId: 7, clientX: 200, clientY: 50 })
    fireEvent.pointerMove(grip()!, { pointerId: 7, clientX: 200 + dx, clientY: 50 })
    fireEvent.pointerUp(grip()!, { pointerId: 7, clientX: 200 + dx, clientY: 50 })
  }
  drag(-60)
  const narrowed = block().width
  expect(narrowed).toBeGreaterThan(0)
  drag(200)
  expect(block().width).toBeUndefined()
})
