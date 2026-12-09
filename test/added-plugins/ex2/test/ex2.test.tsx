import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { addPageIn, createBookIn, pagesOf, WRITTEN } from "matomezu"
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
import EX2_UI from "../ui"

afterEach(cleanup)

const make = () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX2_UI],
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

// フローのブックを作って開き、ページを 1 つ足す
const flow = (instance: ReturnType<typeof make>) => {
  act(() => {
    expect(createBookIn(instance, "s1", { title: "フロー" })).toBe(true)
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    expect(addPageIn(instance, "s1", { type: "ex2:flow", title: "p1" })).toBe(true)
  })
  const page = () => pagesOf(instance.state.getState().books[book]!)[0]!
  return { on: { book }, page }
}

test("フローのブックに判断のひし形とビルトインの箱を置いて線でつなぎ、追加の設定を変え、ビルトインの紙のプレゼンテーションで描く", () => {
  const instance = make()
  const { on, page } = flow(instance)
  // ビルトインの箱を置き、文字のブロックを 1 つ足す（足せなければその断り）
  const placeWithBlock = (item: "@matomezu/box:shape-box", x: number, text: string) => {
    const on = { page: page().id }
    const placed = instance.actions.perform("@matomezu/paper:item-place", { item, at: { x, y: 40 } }, on)
    if (!placed.ok) return placed
    const box = (placed.result as { item: string }).item
    const added = instance.actions.perform(
      "@matomezu/box:block-add" as never,
      { box, props: { text } } as never,
      on as never,
    )
    return added.ok ? placed : added
  }
  const place = (item: "ex2:diamond" | "@matomezu/box:shape-box", x: number, caption: string) => {
    let r: ReturnType<typeof instance.actions.perform> | undefined
    act(() => {
      // ビルトインの箱の文字はブロック、ひし形はキャプション
      r =
        item === "ex2:diamond"
          ? instance.actions.perform(
              "@matomezu/paper:item-place",
              { item, at: { x, y: 40 }, props: { caption } },
              { page: page().id },
            )
          : placeWithBlock(item, x, caption)
    })
    expect(r).toMatchObject({ ok: true })
    return (r as { result: { item: string } }).result.item
  }
  const d = place("ex2:diamond", 40, "判断")
  const b = place("@matomezu/box:shape-box", 300, "処理")
  act(() => {
    expect(
      instance.actions.perform("@matomezu/line:line-connect", { from: d, to: b }, { page: page().id }),
    ).toMatchObject({
      ok: true,
    })
    expect(
      instance.actions.perform(
        "@matomezu/base:pages-update",
        { pages: "all", settings: { "ex2:flow-direction": "right" } },
        on,
      ),
    ).toMatchObject({
      ok: true,
    })
  })
  expect(page()).toMatchObject({ type: "ex2:flow", settings: { "ex2:flow-direction": "right" } })
  expect(page().items).toHaveLength(3)
  expect(document.querySelector("[data-ex2-diamond]")?.textContent).toBe("判断")
})

test("自分のアクションで判断に答える。判断のひし形でないアイテムには断る", () => {
  const instance = make()
  const { page } = flow(instance)
  act(() => {
    instance.actions.perform(
      "@matomezu/paper:item-place",
      { item: "ex2:diamond", at: { x: 40, y: 40 } },
      { page: page().id },
    )
    instance.actions.perform(
      "@matomezu/paper:item-place",
      { item: "@matomezu/box:shape-box", at: { x: 300, y: 40 } },
      { page: page().id },
    )
  })
  const [d, b] = page().items!.map(i => i.id)
  act(() => {
    expect(instance.actions.perform("ex2:diamond-answer", { item: d!, answer: "yes" }, { page: page().id })).toEqual({
      ok: true,
      result: {},
    })
  })
  expect(page().items![0]!.props).toMatchObject({ answer: "yes" })
  expect(document.querySelector("[data-ex2-diamond]")?.getAttribute("data-ex2-diamond")).toBe("yes")
  expect(instance.actions.perform("ex2:diamond-answer", { item: b!, answer: "no" }, { page: page().id })).toMatchObject(
    {
      ok: false,
      reason: "refused",
    },
  )
})

test("追加のダイアログで置き、編集のダイアログで答える（追加は開いた側が渡した置き方に項目の値を渡し、編集は usePerform でアクションを行い、useItem で今の答えを、usePageById でページの名前を読む）", () => {
  const instance = make()
  const { page } = flow(instance)
  // 置き方は開いた側（紙）が渡す。ここでは渡された項目の値で、そのまま置く
  const place = (props: object) =>
    instance.actions.perform(
      "@matomezu/paper:item-place",
      { item: "ex2:diamond", at: { x: 40, y: 40 }, props } as never,
      {
        page: page().id,
      },
    ).ok
      ? WRITTEN
      : ("@matomezu/paper:Does not fit on the paper" as never)
  act(() => instance.actions.openDialog("s1", "ex2:diamond-add", { page: page().id, place }))
  const add = screen.getByRole("dialog", { name: "判断の追加" })
  fireEvent.change(add.querySelector("input")!, { target: { value: "続ける？" } })
  fireEvent.click(screen.getByRole("button", { name: "追加" }))
  expect(screen.queryByRole("dialog")).toBeNull()
  const item = page().items![0]!
  expect(item.props).toMatchObject({ caption: "続ける？" })
  act(() =>
    instance.actions.openDialog("s1", "ex2:diamond-edit", { page: page().id, item: item.id, update: () => WRITTEN }),
  )
  expect(document.querySelector("[data-ex2-page]")?.textContent).toBe("p1")
  expect(screen.getByRole("button", { name: "いいえ" }).getAttribute("aria-pressed")).toBe("false")
  fireEvent.click(screen.getByRole("button", { name: "いいえ" }))
  expect(page().items![0]!.props).toMatchObject({ answer: "no" })
  expect(screen.queryByRole("dialog")).toBeNull()
  // 開き直すと、今の答えのボタンが押された見た目
  act(() =>
    instance.actions.openDialog("s1", "ex2:diamond-edit", { page: page().id, item: item.id, update: () => WRITTEN }),
  )
  expect(screen.getByRole("button", { name: "いいえ" }).getAttribute("aria-pressed")).toBe("true")
  expect(screen.getByRole("button", { name: "はい" }).getAttribute("aria-pressed")).toBe("false")
})

test("判断のひし形は、選んでいないビルトインのタイプ（図面）のブックには置けない", () => {
  const instance = make()
  act(() => {
    createBookIn(instance, "s1", { title: "図面" })
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    addPageIn(instance, "s1", { type: "@matomezu/drawing:drawing", title: "p1" })
  })
  const page = pagesOf(instance.state.getState().books[book]!)[0]!
  const r = instance.actions.perform(
    "@matomezu/paper:item-place",
    { item: "ex2:diamond", at: { x: 0, y: 0 } },
    { page: page.id },
  )
  expect(r).toMatchObject({ ok: false, reason: "refused" })
})

test("絵を base の部品に渡して作った凧のシェイプは、図面に置けて描け、フローチャートには置けない", () => {
  const instance = make()
  expect(instance.catalog.core.pageTypes.get("@matomezu/drawing:drawing")?.items.allowed).toContain("ex2:shape-kite")
  expect(instance.catalog.core.pageTypes.get("@matomezu/flowchart:flowchart")?.items.allowed).not.toContain(
    "ex2:shape-kite",
  )
  act(() => {
    createBookIn(instance, "s1", { title: "図面" })
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    addPageIn(instance, "s1", { type: "@matomezu/drawing:drawing", title: "p1" })
  })
  const page = pagesOf(instance.state.getState().books[book]!)[0]!
  let r: ReturnType<typeof instance.actions.perform> | undefined
  act(() => {
    r = instance.actions.perform(
      "@matomezu/paper:item-place",
      { item: "ex2:shape-kite", at: { x: 0, y: 0 }, props: { caption: "凧" } },
      { page: page.id },
    )
  })
  expect(r).toMatchObject({ ok: true })
  expect(screen.getByText("凧")).toBeDefined()
})
