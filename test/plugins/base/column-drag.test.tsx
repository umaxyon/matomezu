// 列の端のつまみのドラッグ（base の text/useColumnDrag.tsx）: 箱のブロックとデータの本文で、同じに動く
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { pagesOf } from "../../../web/src/core/book"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { columnSides } from "../../../web/src/plugins/base/text/column"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"
import { blocksOf, NEST_BOX } from "../../boxes"
import { drawingPage, testBook } from "../../lineup"
import { savedRows, showFirstBook } from "../../support"

afterEach(cleanup)

const TEXT = "列の幅を縮めるための長い文です。"
const BOX = { id: "a", item: NEST_BOX, x: 40, y: 40, w: 200, h: 160, props: {}, blocks: blocksOf("a", TEXT) }
const DATA = {
  id: "d",
  item: "@matomezu/data:shape-data",
  x: 300,
  y: 40,
  w: 220,
  h: 240,
  props: { caption: "見出し", rule: true, body: TEXT, captionAlign: "left" },
}

// after は、右の端を左へ 40 動かしたあとの列の幅（初めは中いっぱい: 形の幅から、両側の余白と枠の 18 を引いた幅）
const KINDS = [
  {
    name: "箱のブロック",
    select: "a-b0",
    grip: '[data-block-grip="right"]',
    column: '[data-block="a-b0"]',
    after: "142px",
  },
  {
    name: "データの本文",
    select: "d",
    grip: '[data-body-grip="right"]',
    column: "[data-text-block] hr",
    after: "162px",
  },
]

function setup(kind: (typeof KINDS)[number], data: object = DATA) {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: [],
    saved: savedRows([testBook("n1", "幅", [drawingPage("p1", { title: "P", items: [BOX, data as typeof DATA] })])]),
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
  act(() => store.actions.select("s1", [kind.select]))
  return {
    grip: () => document.querySelector<HTMLElement>(kind.grip)!,
    width: () => document.querySelector<HTMLElement>(kind.column)!.style.width,
    items: () => pagesOf(store.state.getState().books.n1!)[0]!.items,
  }
}

test("左揃えの列でつまめるのは右の端だけ", () => {
  expect(columnSides("left")).toEqual(["right"])
})

for (const kind of KINDS) {
  test(`${kind.name}: 取り消すと列の幅は元に戻り、動かさずに離しても何も書かない`, () => {
    const { grip, width, items } = setup(kind)
    const [before, saved] = [width(), items()]
    fireEvent.pointerDown(grip(), { button: 0, pointerId: 7, clientX: 200 })
    fireEvent.pointerMove(grip(), { pointerId: 7, clientX: 160 })
    expect(width()).not.toBe(before)
    fireEvent.pointerCancel(grip(), { pointerId: 7 })
    expect(width()).toBe(before)
    fireEvent.pointerDown(grip(), { button: 0, pointerId: 7, clientX: 200 })
    fireEvent.pointerUp(grip(), { pointerId: 7, clientX: 200 })
    expect(items()).toEqual(saved)
  })

  test(`${kind.name}: つかんだポインタでなければ、動かしても離しても受けない`, () => {
    const { grip, width, items } = setup(kind)
    const [before, saved] = [width(), items()]
    fireEvent.pointerDown(grip(), { button: 0, pointerId: 7, clientX: 200 })
    fireEvent.pointerMove(grip(), { pointerId: 8, clientX: 160 })
    fireEvent.pointerUp(grip(), { pointerId: 8, clientX: 160 })
    expect(width()).toBe(before)
    expect(items()).toEqual(saved)
    fireEvent.pointerUp(grip(), { pointerId: 7, clientX: 160 })
    expect(items()).not.toEqual(saved)
    expect(width()).toBe(kind.after)
  })

  test(`${kind.name}: つまみを押す・離す・ダブルクリックするのは、つまみの外に届かない`, () => {
    const { grip } = setup(kind)
    const reached: string[] = []
    const note = (e: Event) => reached.push(e.type)
    const types = ["pointerdown", "pointerup", "dblclick"]
    for (const type of types) window.addEventListener(type, note)
    try {
      fireEvent.pointerDown(grip(), { button: 0, pointerId: 7, clientX: 200 })
      fireEvent.pointerUp(grip(), { pointerId: 7, clientX: 200 })
      fireEvent.doubleClick(grip())
    } finally {
      for (const type of types) window.removeEventListener(type, note)
    }
    expect(reached).toEqual([])
  })
}

test("書いてある幅が中の幅より広くても、つまみを動かさずに離せば、書いてある幅を変えない", () => {
  const { grip, items } = setup(KINDS[1]!, { ...DATA, props: { ...DATA.props, bodyWidth: 900 } })
  const saved = items()
  fireEvent.pointerDown(grip(), { button: 0, pointerId: 7, clientX: 200 })
  fireEvent.pointerUp(grip(), { pointerId: 7, clientX: 200 })
  expect(items()).toEqual(saved)
})
