// 見出し（@matomezu/box:shape-heading）: 幅と高さは字から決まり（改行で行を分け、幅では折り返さない）、
// 大きさを変えると字ごと大きさが変わる（幅を字の大きさに写し、高さは比で決まる）
import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import { placedSize } from "../../../../web/src/plugins/base"
import { HEADING, HEADING_FONT, HEADING_LINE_HEIGHT, headingSize } from "../../../../web/src/plugins/items/box/heading"
import { CORE_CATALOG, sizedStore } from "../../../support"

const ready = () => sizedStore()
type Store = ReturnType<typeof ready>
const book = (store: Store) => store.state.getState().books.b1 as Book
const at = (store: Store, id: string) => shapesOf(pagesOf(book(store))[0]!).find(i => i.id === id)!
const place = (store: Store, props: Record<string, unknown>) =>
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: HEADING.id, at: { x: 100, y: 100 }, props, crowd: "push" },
    { page: "p1" },
  )
const perform = (store: Store, action: string, args: Record<string, unknown>) =>
  store.actions.perform(action as never, { item: "n1", ...args } as never, { page: "p1" } as never)
const fontSizeAt = (store: Store) => (at(store, "n1").props as { fontSize: number }).fontSize
const sizeAt = (store: Store) => placedSize(CORE_CATALOG, at(store, "n1")) as { w: number; h: number }

test("高さは行の数 × 行の高さ。改行で行を分け、幅はいちばん長い行（折り返さない）", () => {
  const one = headingSize({ text: "見出し", fontSize: 20 })
  const two = headingSize({ text: "見出し\n見出しの二行目", fontSize: 20 })
  expect(one.h).toBe(Math.ceil(20 * HEADING_LINE_HEIGHT))
  expect(two.h).toBe(Math.ceil(2 * 20 * HEADING_LINE_HEIGHT))
  expect(two.w).toBeGreaterThan(one.w)
  expect(headingSize({ text: "あ".repeat(80), fontSize: 20 }).h).toBe(one.h) // 長くても 1 行
  // 字が空でも、字の大きさに比べた幅がある（大きさを変えられる）
  expect(headingSize({ text: "", fontSize: 40 }).w).toBe(2 * headingSize({ text: "", fontSize: 20 }).w)
})

test("置くと字の大きさは 28 で、大きさは字から決まり w・h を持たない。字を変えると大きさが付いてくる", () => {
  const store = ready()
  expect(place(store, { text: "11 月の問い合わせ" }).ok).toBe(true)
  expect(at(store, "n1").props).toEqual({ text: "11 月の問い合わせ", fontSize: HEADING_FONT.start })
  expect(sizeAt(store)).toEqual(headingSize({ text: "11 月の問い合わせ", fontSize: HEADING_FONT.start }))
  expect(perform(store, "@matomezu/paper:item-update", { props: { text: "11 月の\n問い合わせ" } }).ok).toBe(true)
  expect(sizeAt(store).h).toBe(Math.ceil(2 * HEADING_FONT.start * HEADING_LINE_HEIGHT))
})

test("item-resize は、幅を字の大きさに写す（高さは比で決まり h は使わない）。字の大きさの範囲の外は断る", () => {
  const store = ready()
  place(store, { text: "見出し", fontSize: 20 })
  const before = sizeAt(store)
  expect(perform(store, "@matomezu/paper:item-resize", { w: 2 * before.w, h: 1 }).ok).toBe(true)
  expect(fontSizeAt(store)).toBeCloseTo(40, 0)
  expect(Math.abs(sizeAt(store).w - 2 * before.w)).toBeLessThanOrEqual(1)
  expect(sizeAt(store).h).toBe(Math.ceil(fontSizeAt(store) * HEADING_LINE_HEIGHT))
  expect(perform(store, "@matomezu/paper:item-resize", { w: 3 }).ok).toBe(false) // 字の大きさが下限より小さくなる
})
