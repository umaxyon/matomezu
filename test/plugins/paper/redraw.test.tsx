// 紙のビューは形ごとに描き直す: 線 1 本が変わる・形 1 つを動かす・ポインタを乗せる形や選ぶ物が変わるときに、ほかの形のビューを描き直さない（M-0110）

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { type ComponentType, Profiler } from "react"
import { screenOf } from "../../../web/src/core/window"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { NEST_BOX } from "../../../web/src/plugins/items/box/box"
import { BOX_UI } from "../../../web/src/plugins/items/box/ui"
import { LIST_UI } from "../../../web/src/plugins/items/list/ui"
import { DATA_UI } from "../../../web/src/plugins/page-types/data/ui"
import { ITEM_MOVE } from "../../../web/src/plugins/paper/placing/actions"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"
import { drawingPage, testBook } from "../../lineup"
import { showFirstBook } from "../../support"

afterEach(cleanup)

// 形ごとの、形のビューの中を描いた回数（ビューの中のコンポーネントが自分で描き直した分も数える）
const drawn = new Map<string, number>()
const count = (id: string) => drawn.set(id, (drawn.get(id) ?? 0) + 1)
type AnyUi = { ui: { items?: Readonly<Record<string, { view: ComponentType<{ id: string }> }>> } }
// プラグインの見た目 ui の形のビューを、描いた回数を数えるビューに替える
function counted<U extends AnyUi>(ui: U): U {
  const items = Object.fromEntries(
    Object.entries(ui.ui.items ?? {}).map(([type, item]) => {
      const View = item.view
      const Counted = (props: { id: string }) => (
        <Profiler id={props.id} onRender={() => count(props.id)}>
          <View {...props} />
        </Profiler>
      )
      return [type, { ...item, view: Counted }]
    }),
  )
  return { ...ui, ui: { ...ui.ui, items } }
}
const COUNTED = new Set<unknown>([BOX_UI, LIST_UI, DATA_UI])

// 箱 b0〜b4 を横に並べ、線 l0〜l3 で順につないだ図面を開く（others は、ほかに置く形）
function opened(others: readonly object[] = []) {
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
    plugins: BUILTIN_UI.map(p => (COUNTED.has(p) ? (counted(p as unknown as AnyUi) as unknown as typeof p) : p)),
    partial: true,
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    books: [testBook("b", "図", [drawingPage("p1", { items: [...boxes, ...lines, ...others] })])],
  })
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  expect(document.querySelectorAll("[data-item]")).toHaveLength(9 + others.length)
  drawn.clear()
  return store
}
const select = (store: ReturnType<typeof opened>, ids: string[]) =>
  act(() => store.actions.select(screenOf(store.state.getState().window).stages[0]!.id, ids))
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
    expect(store.actions.perform(ITEM_MOVE.id, { items: ["b4"], by: { x: 0, y: 100 } }, { page: "p1" })).toMatchObject({
      ok: true,
    })
  })
  expect([...drawn.keys()]).toEqual(["b4"])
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

test("選ぶ物を b1 から b3 に替えると、描き直す箱のビューは b1 と b3 だけ", () => {
  const store = opened()
  select(store, ["b1"])
  drawn.clear()
  select(store, ["b3"])
  expect([...drawn.keys()].sort()).toEqual(["b1", "b3"])
})

test("リストとデータを置いた図面で選ぶ物を替えても、リストとデータのビューは描き直さない", () => {
  const list = {
    id: "list",
    item: "@matomezu/list:shape-list",
    x: 20,
    y: 200,
    w: 200,
    h: 120,
    props: { caption: "リスト" },
    children: [{ id: "r1", item: "list.row", props: { caption: "行" } }],
  }
  const data = {
    id: "data",
    item: "@matomezu/data:shape-data",
    x: 300,
    y: 200,
    w: 220,
    h: 240,
    props: { caption: "見出し", body: "本文" },
  }
  const store = opened([list, data])
  select(store, ["b1"])
  select(store, ["b2", "b3"])
  select(store, [])
  expect([...drawn.keys()].filter(id => id === "list" || id === "data")).toEqual([])
  // 自分を選べば描き直す（本文の幅のつまみを出す）
  select(store, ["data"])
  expect(drawn.has("data")).toBe(true)
})
