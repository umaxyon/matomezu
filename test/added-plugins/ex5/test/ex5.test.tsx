// ex5（文字を持たず、中身のフィールドが children でない形）で、自分の意味の theme の項目・文字を持たない形の幅・children でない中身のフィールドを確かめる（themeProp の型は type-checks.ts）

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, render } from "@testing-library/react"
import { addPageIn, createBookIn, nextItemId, pagesOf } from "matomezu"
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
import EX5_UI from "../ui"

afterEach(cleanup)

interface Page {
  id: string
  items?: { id: string; item: string; w?: number; tiles?: { id: string }[] }[]
}

const shelf = () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX5_UI],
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
  act(() => {
    expect(createBookIn(instance, "s1", { title: "棚" })).toBe(true)
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    expect(addPageIn(instance, "s1", { type: "ex5:shelf", title: "p1" })).toBe(true)
  })
  const on = { book }
  const page = () => pagesOf(instance.state.getState().books[book]!)[0] as unknown as Page
  const place = (props: { theme?: "warm" | "cool"; caption?: string }, w?: number) => {
    let r: ReturnType<typeof instance.actions.perform> | undefined
    act(() => {
      r = instance.actions.perform(
        "@matomezu/paper:item-place",
        { item: "ex5:tiles", at: { x: 40, y: 40 }, w, props },
        { page: page().id },
      )
    })
    return r!
  }
  return { instance, on, page, place }
}

test("タイルを置き、札を足すと中身のフィールド tiles に入る", () => {
  const { instance, page, place } = shelf()
  const item = (place({}) as { result: { item: string } }).result.item
  act(() => {
    for (const color of ["#ff0000", "#00ff00"])
      expect(instance.actions.perform("ex5:tile-add", { item, color }, { page: page().id })).toMatchObject({ ok: true })
  })
  expect(page().items![0]!.tiles).toHaveLength(2)
  // プラグインが持つテーマキーも、タイルの要素で --tiles-fill として読める
  expect(document.querySelector<HTMLElement>("[data-item]")?.style.getPropertyValue("--tiles-fill")).not.toBe("")
})

test("自分の認可ステップ: 1 ページの札が 6 枚になると、そのページに札を足すのを止め、止めたステップの id を返す", () => {
  const { instance, page, place } = shelf()
  const item = (place({}) as { result: { item: string } }).result.item
  const add = () => instance.actions.perform("ex5:tile-add", { item, color: "#ff0000" }, { page: page().id })
  act(() => {
    for (let i = 0; i < 6; i++) expect(add()).toMatchObject({ ok: true })
    expect(add()).toEqual({ ok: false, reason: "denied", permission: "ex5:tile-limit" })
  })
  expect(page().items![0]!.tiles).toHaveLength(6)
})

test("ビューの content に、中身のフィールド tiles の札が来る（children でなくても）", () => {
  const { instance, page, place } = shelf()
  const item = (place({}) as { result: { item: string } }).result.item
  act(() => {
    instance.actions.perform("ex5:tile-add", { item, color: "#ff0000" }, { page: page().id })
  })
  expect(document.querySelector("[data-ex5-tiles]")?.getAttribute("data-ex5-tiles")).toBe("1")
  // 形のビューには、ステージの今の倍率も渡る
  expect(document.querySelector("[data-ex5-tiles]")?.getAttribute("data-ex5-zoom")).toBe("1")
})

test("自分の意味の theme の項目（札の色合い）を持つ形を置ける", () => {
  const { place } = shelf()
  expect(place({ theme: "cool" })).toMatchObject({ ok: true })
})

test("文字を持たない形は、caption の項目を変えても幅が変わらない", () => {
  const { instance, page, place } = shelf()
  const item = (place({ caption: "a" }, 100) as { result: { item: string } }).result.item
  act(() => {
    expect(
      instance.actions.perform(
        "@matomezu/paper:item-update",
        { item, props: { caption: "とても長い札の並びの名前" } },
        { page: page().id },
      ),
    ).toMatchObject({ ok: true })
  })
  expect(page().items![0]!.w).toBe(100)
})

test("次に置くアイテムの id は、中身のフィールド tiles の札の id とも重ならない", () => {
  const { instance, on, page, place } = shelf()
  const item = (place({}) as { result: { item: string } }).result.item
  let tile = ""
  act(() => {
    const r = instance.actions.perform("ex5:tile-add", { item, color: "#ff0000" }, { page: page().id })
    tile = (r as { result: { tile: string } }).result.tile
  })
  const ids = new Set<string>()
  for (let k = 0; k < 20; k++) ids.add(nextItemId(pagesOf(instance.state.getState().books[on.book]!)[0]!, () => tile))
  expect(ids.has(tile)).toBe(false)
})

test("自分の道具の組: 棚の図の道具は、選択・仕分け・ハンドの順に回り、道具の切り替えのボタンに仕分けの道具の名前とアイコンが出る", () => {
  const { instance } = shelf()
  const tools = [1, 2, 3].map(() => {
    act(() => {
      instance.actions.command("s1", "@matomezu/base:tool-next")
    })
    return document.querySelector("[data-stage='s1']")?.getAttribute("data-tool")
  })
  expect(tools).toEqual(["ex5:sort", "@matomezu/base:hand", "@matomezu/base:select"])
  act(() => {
    instance.actions.command("s1", "@matomezu/base:tool-next")
  })
  expect(document.querySelector("button[aria-label='仕分けツール'] svg")).not.toBeNull()
})
