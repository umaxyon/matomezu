import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import { NO_PAGE_LOOK } from "../../../../web/src/core/used-pages"
import { aiColorsOfPage, NO_AI_COLORS } from "../../../../web/src/plugins/base/ai-look"
import { resolveTokens } from "../../../../web/src/plugins/base/book-look/tokens"
import { BOX, NEST_BOX } from "../../../../web/src/plugins/items/box/box"
import { paintVars } from "../../../../web/src/plugins/items/box/paint"
import { type newStore, sizedStore } from "../../../support"

const ready = () => sizedStore()
const items = (store: ReturnType<typeof newStore>) => shapesOf(pagesOf(store.state.getState().books.b1 as Book)[0]!)
const place = (store: ReturnType<typeof newStore>, props: Record<string, unknown>, x = 100) =>
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x, y: 100 }, props },
    { page: "p1" },
  )
const update = (store: ReturnType<typeof newStore>, props: Record<string, unknown>) =>
  store.actions.perform("@matomezu/paper:item-update", { item: "n1", props }, { page: "p1" })

test("箱の色は代表色の名前か #rrggbb。ほかは断り、null で消す", () => {
  const store = ready()
  expect(place(store, { color: "primary" }).ok).toBe(true)
  expect(place(store, { color: "#ff0000" }, 300).ok).toBe(true)
  expect(place(store, { color: "red" }, 500).ok).toBe(false)
  expect(update(store, { color: "danger" }).ok).toBe(true)
  expect(items(store)[0]!.props).toMatchObject({ color: "danger" })
  expect(update(store, { color: "#12345" }).ok).toBe(false)
  expect(update(store, { color: null }).ok).toBe(true)
  expect("color" in items(store)[0]!.props).toBe(false)
})

test("テーマごとに代表色を持ち、その上の文字は明るい色ならテーマの文字の色、暗い色なら白", () => {
  const store = ready()
  const tokens = (theme: string) => resolveTokens(store.catalog.core, theme, BOX.tokens)
  expect(tokens("@matomezu/base:standard")["palette.primary"]).toEqual({ light: "#3b82f6", dark: "#3b82f6" })
  expect(tokens("@matomezu/base:standard")["palette.primary.ink"]).toEqual({ light: "#ffffff", dark: "#ffffff" })
  expect(tokens("@matomezu/base:sticky")["palette.primary"]).toEqual({ light: "#cfe2ff", dark: "#cfe2ff" })
  expect(tokens("@matomezu/base:sticky")["palette.primary.ink"]).toEqual({ light: "#3b3524", dark: "#3b3524" })
  expect(tokens("@matomezu/base:simple")["palette.danger"]).toEqual({ light: "#fecaca", dark: "#fecaca" })
})

test("色は箱の塗りと文字のテーマキーを上書きする。代表色はテーマの代表色の変数を指し、#rrggbb は暗ければ文字を白に", () => {
  expect(paintVars(undefined)).toBeUndefined()
  expect(paintVars("warn")).toEqual({
    "--box-fill": "var(--theme-palette-warn)",
    "--box-text": "var(--theme-palette-warn-ink)",
  })
  expect(paintVars("#fde68a")).toEqual({ "--box-fill": "#fde68a", "--box-text": "var(--theme-light-fill-ink)" })
  expect(paintVars("#1e3a8a")).toEqual({ "--box-fill": "#1e3a8a", "--box-text": "#ffffff" })
})

test("枠線だけと太さは内包ボックス専用。既存の箱は塗りのままで、指定を消すと元に戻る", () => {
  const store = ready()
  expect(BOX.props.safeParse({ fillMode: "outline" }).success).toBe(false)
  expect(BOX.props.safeParse({ outlineWidth: 1 }).success).toBe(false)
  expect(place(store, { color: "primary" }).ok).toBe(true)
  expect(items(store)[0]!.props).toEqual({ color: "primary" })
  for (const width of [0, 1.5, 5]) expect(update(store, { outlineWidth: width }).ok).toBe(false)
  expect(update(store, { fillMode: true }).ok).toBe(false)
  for (const width of [1, 2, 3, 4]) {
    expect(update(store, { fillMode: "outline", outlineWidth: width }).ok).toBe(true)
    expect(items(store)[0]!.props).toMatchObject({ fillMode: "outline", outlineWidth: width })
  }
  expect(update(store, { fillMode: null, outlineWidth: null }).ok).toBe(true)
  expect(items(store)[0]!.props).toEqual({ color: "primary" })
  expect(paintVars("primary", "filled")).toEqual(paintVars("primary"))
})

test("枠線だけの AI の色は紙の色とテーマの文字色、線は選んだ色か文字色", () => {
  const store = ready()
  expect(place(store, { fillMode: "outline", color: "#19835b" }).ok).toBe(true)
  expect(place(store, { fillMode: "outline" }, 300).ok).toBe(true)
  const page = pagesOf(store.state.getState().books.b1 as Book)[0]!
  const colors = aiColorsOfPage(store.catalog.core, page, () => undefined, NO_PAGE_LOOK)
  if (colors === NO_AI_COLORS) throw new Error("no colors")
  const text = colors.defaults[NEST_BOX.id]!.text
  expect(colors.overrides.n1).toEqual({ fill: colors.paper, text, line: "#19835b" })
  expect(colors.overrides.n2).toEqual({ fill: colors.paper, text, line: text })
  expect(paintVars("primary", "outline")).toEqual({
    "--box-fill": "transparent",
    "--box-line": "var(--theme-palette-primary)",
  })
})
