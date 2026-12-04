// 紙のビューは形ごとに描き直す: 線 1 本が変わる・形 1 つを動かす・ポインタを乗せる形が変わるときに、ほかの形のビューを描き直さない（M-0110）

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import type { ComponentProps } from "react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { BoxView } from "../../../web/src/plugins/items/box/BoxView"
import { NEST_BOX } from "../../../web/src/plugins/items/box/box"
import { BOX_UI } from "../../../web/src/plugins/items/box/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"
import { drawingPage, testBook } from "../../lineup"
import { showFirstBook } from "../../support"

afterEach(cleanup)

// 箱ごとの、箱のビューを描いた回数
const drawn = new Map<string, number>()
function CountedBox(props: ComponentProps<typeof BoxView>) {
  drawn.set(props.id, (drawn.get(props.id) ?? 0) + 1)
  return <BoxView {...props} />
}
const COUNTED_BOX_UI = {
  ...BOX_UI,
  ui: {
    ...BOX_UI.ui,
    items: { ...BOX_UI.ui.items, [NEST_BOX.id]: { ...BOX_UI.ui.items[NEST_BOX.id], view: CountedBox } },
  },
}

// 箱 b0〜b4 を横に並べ、線 l0〜l3 で順につないだ図面を開く
function opened() {
  const boxes = Array.from({ length: 5 }, (_, i) => ({
    id: `b${i}`,
    item: NEST_BOX.id,
    x: 20 + i * 120,
    y: 40,
    w: 64,
    h: 40,
    props: {},
    blocks: [{ id: `b${i}-t`, text: String(i) }],
  }))
  const lines = Array.from({ length: 4 }, (_, i) => ({
    id: `l${i}`,
    item: "@matomezu/line:connector-line",
    from: `b${i}`,
    to: `b${i + 1}`,
    props: {},
  }))
  const store = createMatomezu({
    plugins: BUILTIN_UI.map(p => (p === BOX_UI ? COUNTED_BOX_UI : p)),
    partial: true,
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    books: [testBook("b", "図", [drawingPage("p1", { items: [...boxes, ...lines] })])],
  })
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  expect(document.querySelectorAll("[data-item]")).toHaveLength(9)
  drawn.clear()
  return store
}
const el = (id: string) => document.querySelector(`[data-item="${id}"]`) as Element

test("線を 1 本足しても、線を破線にしても、箱のビューは描き直さない", () => {
  const store = opened()
  act(() => {
    expect(
      store.actions.perform("@matomezu/line:line-connect", { from: "b0", to: "b2" }, { page: "p1" }),
    ).toMatchObject({ ok: true })
  })
  expect(document.querySelectorAll("[data-item]")).toHaveLength(10)
  act(() => {
    expect(
      store.actions.perform("@matomezu/line:line-update", { line: "l1", props: { dash: "dashed" } }, { page: "p1" }),
    ).toMatchObject({ ok: true })
  })
  expect(el("l1").querySelector("[data-dashed='true']")).not.toBeNull()
  expect([...drawn]).toEqual([])
})

test("箱を 1 つ動かすと、その箱のビューだけを描き直す", () => {
  const store = opened()
  act(() => {
    expect(
      store.actions.perform("@matomezu/paper:item-move", { items: ["b4"], by: { x: 0, y: 100 } }, { page: "p1" }),
    ).toMatchObject({ ok: true })
  })
  expect([...drawn]).toEqual([["b4", 1]])
})

test("ポインタを乗せる形が変わっても、箱のビューは描き直さず、乗せた形にだけ線を引く〇を出す", () => {
  opened()
  act(() => {
    fireEvent.pointerEnter(el("b1"))
  })
  expect(el("b1").querySelector("[data-port]")).not.toBeNull()
  act(() => {
    fireEvent.pointerLeave(el("b1"))
    fireEvent.pointerEnter(el("b3"))
  })
  expect(el("b1").querySelector("[data-port]")).toBeNull()
  expect(el("b3").querySelector("[data-port]")).not.toBeNull()
  expect([...drawn]).toEqual([])
})
