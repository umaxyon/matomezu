// 書き込みの量の上限: 上限を超えて増やす書き込みは perform が断り、上限を超えた物でも増やさない書き込みは通す。読む所では見ない
import { describe, expect, test } from "bun:test"
import { checkBooks } from "../../web/src/core/book-read"
import {
  ARGS_BYTES_MAX,
  itemCountOf,
  jsonOver,
  PAGE_BYTES_MAX,
  PAGE_ITEMS_MAX,
  pageGrewPastLimits,
  RECORD_BYTES_MAX,
  recordGrewPastLimit,
} from "../../web/src/core/limits"
import { performIn, type World } from "../../web/src/core/perform-world"
import type { Page } from "../../web/src/core/schema/page"
import { NEST_BOX } from "../boxes"
import { drawingPage, testBook } from "../lineup"
import { actionCtx, CORE_CATALOG, libraryWith } from "../support"

const PLACE = "@matomezu/paper:item-place"
const CONNECT = "@matomezu/line:line-connect"
const REMOVE = "@matomezu/paper:item-remove"

const boxes = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `s${i}`, item: NEST_BOX, x: 0, y: 0, props: {} }))
const pageWith = (n: number) => drawingPage("p1", { title: "P", items: boxes(n) } as never)
const worldWith = (n: number): World => ({
  ...libraryWith([testBook("b1", "ブック", [pageWith(n)])]),
  settings: {},
  annotations: {},
  records: {},
  counters: {},
})
// 線を 1 本足す（アイテムが 1 つ増える。置く所の空きに依らない）
const connect = (w: World) => performIn(w, CONNECT, { from: "s0", to: "s1" }, { page: "p1" }, actionCtx())

describe("ページの中のアイテムの数", () => {
  test("上限まで置け、上限を超えて置くのは断る", () => {
    expect(connect(worldWith(PAGE_ITEMS_MAX - 1)).ok).toBe(true)
    const over = connect(worldWith(PAGE_ITEMS_MAX))
    expect(over).toMatchObject({ ok: false, reason: "refused" })
    expect(over.ok ? "" : (over as { detail?: string }).detail).toContain("would grow past what a page holds")
  })

  test("上限を超えたページでも、減らす書き込みは通り、読む所は読める", () => {
    const w = worldWith(PAGE_ITEMS_MAX + 10)
    expect(performIn(w, REMOVE, { items: ["s0"] }, { page: "p1" }, actionCtx()).ok).toBe(true)
    expect(checkBooks(CORE_CATALOG, [testBook("b1", "ブック", [pageWith(PAGE_ITEMS_MAX + 10)])]).books).toHaveLength(1)
  })

  test("数えるのは、どの深さの形・つなぐもの・形だけの並びの形", () => {
    const page = {
      ...drawingPage("p1"),
      items: [
        { id: "n", item: NEST_BOX, x: 0, y: 0, props: {}, shapes: boxes(2) },
        { id: "l", item: "@matomezu/line:connector-line", from: "s0", to: "s1", props: {} },
      ],
      slide: [{ id: "t", item: NEST_BOX, x: 0, y: 0, props: {} }],
    } as unknown as Page
    expect(itemCountOf(page)).toBe(5)
  })
})

test("アクションの引数が上限を超えれば断る", () => {
  const big = "a".repeat(ARGS_BYTES_MAX + 1)
  const done = performIn(worldWith(0), PLACE, { item: NEST_BOX, at: { x: 0, y: 0 }, big }, { page: "p1" }, actionCtx())
  expect(done).toMatchObject({
    ok: false,
    reason: "refused",
    detail: `the arguments of ${PLACE} are larger than an action takes`,
  })
})

describe("大きさ", () => {
  test("UTF-8 のバイト数で測る（日本語は 1 字 3 バイト）", () => {
    const n = Math.floor((1000 - 2) / 3) // JSON の引用符の 2 バイトを除く
    expect(jsonOver("あ".repeat(n), 1000)).toBe(false)
    expect(jsonOver("あ".repeat(n + 1), 1000)).toBe(true)
  })

  const text = (len: number) => ({ ...drawingPage("p1"), text: "a".repeat(len) }) as unknown as Page
  const cases: [string, Page | undefined, Page, boolean][] = [
    ["上限の中", undefined, text(1000), false],
    ["新しいページが上限を超える", undefined, text(PAGE_BYTES_MAX), true],
    ["上限を超えて増やす", text(PAGE_BYTES_MAX), text(PAGE_BYTES_MAX + 10), true],
    ["上限を超えたまま減らす", text(PAGE_BYTES_MAX + 10), text(PAGE_BYTES_MAX), false],
  ]
  for (const [name, before, after, grew] of cases)
    test(`ページ: ${name}`, () => expect(pageGrewPastLimits(before, after)).toBe(grew))

  test("レコード: 上限を超えて増やすのだけ断る", () => {
    const rec = (len: number) => ({ body: "a".repeat(len) })
    expect(recordGrewPastLimit(undefined, rec(1000))).toBe(false)
    expect(recordGrewPastLimit(undefined, rec(RECORD_BYTES_MAX))).toBe(true)
    expect(recordGrewPastLimit(rec(RECORD_BYTES_MAX + 10), rec(RECORD_BYTES_MAX))).toBe(false)
  })
})
