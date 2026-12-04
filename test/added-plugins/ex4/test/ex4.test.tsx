// ex4（2 つ目のつなぐもの）で、追加プラグインのつなぐものが、ビルトインの線と並んで描かれ・薄くする求めが効き・端が消えれば消え・線を外しても組めることを確かめる（ツールボックスに出せないことは type-checks.ts）。

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { addPageIn, connectorsOf, createBookIn, pagesOf } from "matomezu"
import {
  BUILTIN_CONTROL_CENTER,
  BUILTIN_UI,
  createMatomezu,
  DEFAULT_LAYOUT,
  MatomezuProvider,
  openedIn,
  placeAdded,
  WindowRoot,
} from "matomezu/testing"
import { NO_SCENE, useShapeScene } from "matomezu/ui"
import EX4_UI from "../ui"

afterEach(cleanup)

const make = (ex4 = EX4_UI) => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [ex4],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  // 最初のブックを窓に出す（ブックが無ければ、何も開かないステージのブックスクリーンを開く）
  if (!instance.actions.showBook(Object.keys(instance.state.getState().books)[0] ?? ""))
    instance.actions.openScreen("@matomezu/base:book-screen", {})
  render(
    <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  return instance
}

interface Page {
  id: string
  items?: { id: string; item: string; from?: string; to?: string }[]
}

// 関係図を作って開き、箱を 3 つ置く（a と b を関係線で、b と c をビルトインの線で結ぶ）
const map = (ex4 = EX4_UI) => {
  const instance = make(ex4)
  act(() => {
    expect(createBookIn(instance, "s1", { title: "関係図" })).toBe(true)
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    expect(addPageIn(instance, "s1", { type: "ex4:map", title: "p1" })).toBe(true)
  })
  const on = { book }
  const page = () => pagesOf(instance.state.getState().books[book]!)[0] as unknown as Page
  const box = (x: number) => {
    let r: ReturnType<typeof instance.actions.perform> | undefined
    act(() => {
      r = instance.actions.perform(
        "@matomezu/paper:item-place",
        { item: "@matomezu/box:shape-box", at: { x, y: 40 } },
        { page: page().id },
      )
    })
    return (r as { result: { item: string } }).result.item
  }
  const [a, b, c] = [box(40), box(300), box(560)]
  act(() => {
    expect(instance.actions.perform("ex4:relate", { from: a, to: b }, { page: page().id })).toMatchObject({ ok: true })
    expect(
      instance.actions.perform("@matomezu/line:line-connect", { from: b, to: c }, { page: page().id }),
    ).toMatchObject({ ok: true })
  })
  const el = (id: string) => document.querySelector(`[data-item="${id}"]`)!
  return { instance, on, page, a, b, c, el }
}

test("関係線とビルトインの線を同じページに引き、どちらも描く", () => {
  const { page, a } = map()
  expect(page().items!.map(i => i.item)).toEqual([
    "@matomezu/box:shape-box",
    "@matomezu/box:shape-box",
    "@matomezu/box:shape-box",
    "ex4:relation",
    "@matomezu/line:connector-line",
  ])
  expect(document.querySelectorAll("[data-ex4-relation]")).toHaveLength(1)
  // E2: 形にはどちらのつなぐものの〇も重ねる（関係線の〇はいつも出す）
  expect(document.querySelector(`[data-ex4-port="${a}"]`)).not.toBeNull()
})

test("関係線のビューが薄くするよう求めた形は薄くなる（外側のつなぐものの ShapeMarks も効く）", () => {
  const { a, c, el } = map()
  fireEvent.pointerEnter(el(a))
  expect(el(a).querySelector("[data-port]")).not.toBeNull() // 乗せたことは線の〇で分かる
  // a に乗せると、関係線は a と b のほかを薄くするよう求める。内側のビルトインのラインビューが何も求めないので、c は薄くならない
  expect(el(c).getAttribute("data-look")).toBe("faded")
})

test("〇は形の様子から選んだ分（関係線の端か）が変わったときだけ描き直す（ポインタを乗せる形が変わっても描き直さない）", () => {
  // 形ごとの、〇と同じ分（関係線の端か）を選んで読む物を描いた回数
  const drawn = new Map<string, number>()
  const Port = EX4_UI.ui.connectors["ex4:relation"].overlay
  if (!Port) throw new Error("関係線の〇が無い")
  const Counted = ({ id }: { id: string }) => {
    useShapeScene(
      scene =>
        scene !== NO_SCENE &&
        connectorsOf(scene.page).some(r => r.item === "ex4:relation" && (r.from === id || r.to === id)),
    )
    drawn.set(id, (drawn.get(id) ?? 0) + 1)
    return <Port id={id} />
  }
  const counted = {
    ...EX4_UI,
    ui: { connectors: { "ex4:relation": { ...EX4_UI.ui.connectors["ex4:relation"], overlay: Counted } } },
  }
  const { instance, page, a, b, c, el } = map(counted)
  expect(el(a).querySelector("[data-ex4-related]")).not.toBeNull()
  expect(el(c).querySelector("[data-ex4-related]")).toBeNull()
  drawn.clear()
  act(() => {
    fireEvent.pointerEnter(el(a))
    fireEvent.pointerLeave(el(a))
    fireEvent.pointerEnter(el(c))
  })
  expect([...drawn]).toEqual([])
  // b と c を関係線で結ぶと、端になった c の〇だけを描き直す
  act(() => {
    expect(instance.actions.perform("ex4:relate", { from: b, to: c }, { page: page().id })).toMatchObject({ ok: true })
  })
  expect([...drawn.keys()]).toEqual([c])
  expect(el(c).querySelector("[data-ex4-related]")).not.toBeNull()
})

test("端の形を消すと、端の無くなった関係線も消える（つなぐものが tidy を書かなくても）", () => {
  const { instance, page, a } = map()
  act(() => {
    expect(instance.actions.perform("@matomezu/paper:item-remove", { items: [a] }, { page: page().id })).toMatchObject({
      ok: true,
    })
  })
  expect(page().items!.filter(i => i.item === "ex4:relation")).toEqual([])
})

test("ビルトインの線（と線を選ぶ図面・フローチャート）を外しても、既定の UI マッピングで組める", () => {
  const plugins = BUILTIN_UI.filter(
    ui => !["@matomezu/line", "@matomezu/drawing", "@matomezu/flowchart"].includes(ui.id),
  )
  const instance = createMatomezu({ plugins, controlCenter: BUILTIN_CONTROL_CENTER, partial: true })
  // 最初のブックを窓に出す（ブックが無ければ、何も開かないステージのブックスクリーンを開く）
  if (!instance.actions.showBook(Object.keys(instance.state.getState().books)[0] ?? ""))
    instance.actions.openScreen("@matomezu/base:book-screen", {})
  expect(() =>
    render(
      <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
        <WindowRoot />
      </MatomezuProvider>,
    ),
  ).not.toThrow()
})
