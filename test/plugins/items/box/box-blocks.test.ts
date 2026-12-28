// 箱のブロックのアクション: 足す・変える・消す・動かす。ブロックが変わると、箱は 20 字まで右へ広がる（右の形は押さず、届かない分は折り返す）。下へは伸びて下の形を押し、押せなければ断る
import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import { NOT_TRUNCATED } from "../../../../web/src/plugins/base/ai-look/truncated"
import { placedSize } from "../../../../web/src/plugins/base/place/placed"
import { GAP } from "../../../../web/src/plugins/base/place/push"
import { shapesText } from "../../../../web/src/plugins/base/search/shape-text"
import { blocksPlaceWidth } from "../../../../web/src/plugins/base/text/blocks"
import { BOX_LOOK, boxTruncated, headHeight } from "../../../../web/src/plugins/items/box/size"
import { boxLabel, placeBox } from "../../../boxes"
import { type newStore, sizedStore, CORE_CATALOG as TEXT_CATALOG } from "../../../support"

const ON = { page: "p1" }
const page = (store: ReturnType<typeof newStore>) => pagesOf(store.state.getState().books.b1 as Book)[0]!
const shape = (store: ReturnType<typeof newStore>, id: string) => shapesOf(page(store)).find(s => s.id === id)!
const blocks = (store: ReturnType<typeof newStore>, id = "n1") =>
  ((shape(store, id) as { blocks?: { id: string; text: string }[] }).blocks ?? []).map(b => b.text)
const PAD_X = 2 * (BOX_LOOK.border + BOX_LOOK.padX)

const add = (store: ReturnType<typeof newStore>, box: string, text: string, before?: string) =>
  store.actions.perform("@matomezu/box:block-add", { box, props: { text }, ...(before ? { before } : {}) }, ON)

test("ブロックを足すと id を返し、before の前（無ければ最後）に入る。変える・消す・動かすができる。無いブロックは断る", () => {
  const store = sizedStore()
  placeBox(store, { at: { x: 100, y: 100 } }, "", ON)
  const a = add(store, "n1", "一")
  const b = add(store, "n1", "三")
  expect(a.ok && b.ok).toBe(true)
  const first = (a as { result: { block: string } }).result.block
  const last = (b as { result: { block: string } }).result.block
  add(store, "n1", "二", last)
  expect(blocks(store)).toEqual(["一", "二", "三"])
  const perform = (action: string, args: object) => store.actions.perform(action as never, args as never, ON as never)
  expect(
    perform("@matomezu/box:block-update", { box: "n1", block: first, props: { text: "壱", align: "center" } }).ok,
  ).toBe(true)
  expect((shape(store, "n1") as { blocks: object[] }).blocks[0]).toMatchObject({ text: "壱", align: "center" })
  expect(perform("@matomezu/box:block-update", { box: "n1", block: first, props: { align: null } }).ok).toBe(true)
  expect((shape(store, "n1") as { blocks: object[] }).blocks[0]).toMatchObject({ align: "left" })
  expect(perform("@matomezu/box:block-update", { box: "n1", block: first, props: { text: "" } }).ok).toBe(false)
  expect(perform("@matomezu/box:block-move", { box: "n1", block: last, before: first }).ok).toBe(true)
  expect(blocks(store)).toEqual(["三", "壱", "二"])
  expect(perform("@matomezu/box:block-remove", { box: "n1", blocks: [first, "nope"] }).ok).toBe(false)
  expect(perform("@matomezu/box:block-remove", { box: "n1", blocks: [first] }).ok).toBe(true)
  expect(blocks(store)).toEqual(["三", "二"])
  expect(add(store, "n1", "")).toMatchObject({ ok: false })
  expect(add(store, "nope", "x")).toMatchObject({ ok: false })
})

test("1 行にしても字の改行はそのままで、null で折り返すに戻せる。折り返すは lines を持たない形にそろえる", () => {
  const store = sizedStore()
  placeBox(store, { at: { x: 100, y: 100 } }, "", ON)
  const done = add(store, "n1", "一つ目\n二つ目")
  const block = (done as { result: { block: string } }).result.block
  const update = (props: object) =>
    store.actions.perform("@matomezu/box:block-update", { box: "n1", block, props } as never, ON as never)
  expect(update({ lines: "single" }).ok).toBe(true)
  expect((shape(store, "n1") as { blocks: object[] }).blocks[0]).toMatchObject({
    text: "一つ目\n二つ目",
    lines: "single",
  })
  expect(update({ lines: null }).ok).toBe(true)
  expect((shape(store, "n1") as { blocks: object[] }).blocks[0]).not.toHaveProperty("lines")
  expect(update({ lines: "single" }).ok && update({ lines: "wrap" }).ok).toBe(true)
  expect((shape(store, "n1") as { blocks: object[] }).blocks[0]).not.toHaveProperty("lines")
  expect(blocks(store)).toEqual(["一つ目\n二つ目"])
  store.actions.perform("@matomezu/box:block-add", { box: "n1", props: { text: "五\n六", lines: "single" } }, ON)
  expect(blocks(store)).toEqual(["一つ目\n二つ目", "五\n六"])
})

test("箱の名前は最初の空白だけでない行、ブロックの名前はそのブロックの最初の行", () => {
  const store = sizedStore()
  placeBox(store, { at: { x: 100, y: 100 } }, "**見出し**\n二行目", ON)
  const done = add(store, "n1", "本文")
  const block = (done as { result: { block: string } }).result.block
  const def = store.catalog.core.items.get("@matomezu/box:shape-nest-box") as unknown as {
    labelOf(box: unknown, id: string): string
  }
  expect(def.labelOf(shape(store, "n1"), "n1")).toBe("見出し")
  expect(def.labelOf(shape(store, "n1"), block)).toBe("本文")
  expect(boxLabel(shape(store, "n1"))).toBe("**見出し**\n二行目")
})

test("ブロックを足すと、最初の行が 20 字まで見える幅まで右へ広がり、ブロックが全部見える高さまで下へ伸びる", () => {
  const store = sizedStore()
  const long = "あ".repeat(30)
  placeBox(store, { at: { x: 100, y: 100 } }, long, ON)
  const want = blocksPlaceWidth([{ id: "x", text: long, align: "left" }]) + PAD_X
  const box = shape(store, "n1")
  expect(box).toMatchObject({ x: 100, w: want })
  expect(box.h).toBe(Math.max(64, headHeight((box as never as { blocks: never }).blocks, want)))
})

test("右の形は押さずに、その手前の間隔まで広がって折り返す。下の形は押して伸びる。押せなければ断る", () => {
  const store = sizedStore()
  placeBox(store, { at: { x: 100, y: 100 }, w: 64, h: 64 }, "", ON)
  placeBox(store, { at: { x: 200, y: 100 }, w: 64, h: 64 }, "", ON)
  placeBox(store, { at: { x: 100, y: 180 }, w: 64, h: 64 }, "", ON)
  expect(add(store, "n1", "あ".repeat(60)).ok).toBe(true)
  expect(shape(store, "n2")).toMatchObject({ x: 200, y: 100 })
  const grown = shape(store, "n1")
  expect(grown.w).toBe(200 - GAP - 100)
  expect(grown.h).toBeGreaterThan(64)
  expect(shape(store, "n3").y).toBe(100 + grown.h! + GAP)
  // 下に紙が無ければ断り、何も変えない
  const low = placeBox(store, { at: { x: 600, y: 794 - 64 }, w: 64, h: 64 }, "", ON) as { result: { item: string } }
  const id = low.result.item
  expect(add(store, id, "あ".repeat(200)).ok).toBe(false)
  expect(blocks(store, id)).toEqual([])
})

test("箱を置いてブロックを足すのは、画面の履歴の 1 つの段（1 回の元に戻すで箱ごと消える）", async () => {
  const store = sizedStore()
  placeBox(store, { at: { x: 100, y: 100 } }, "見出し", ON)
  await Promise.resolve()
  expect(store.state.getState().history.b1?.undo).toHaveLength(1)
})

test("箱の文字は、全部のブロックの装飾を外した文字を改行でつなぐ", () => {
  const box = {
    id: "t",
    item: "@matomezu/box:shape-box",
    x: 0,
    y: 0,
    props: {},
    blocks: [
      { id: "k1", text: "**見出し**", align: "left" },
      { id: "k2", text: "一行目\n{warn:二行目}", align: "left" },
    ],
  }
  expect(shapesText(TEXT_CATALOG, [box])).toBe("見出し\n一行目\n二行目")
})

test("内包ボックスのブロックの上下指定は編集で残り、一括指定で消える", () => {
  const store = sizedStore()
  const box = "n1"
  expect(
    placeBox(store, { at: { x: 100, y: 100 }, props: { textPadding: "compact", vAlign: "top" } }, "名前", ON).ok,
  ).toBe(true)
  const added = store.actions.perform(
    "@matomezu/box:block-add",
    { box, props: { text: "IP", vAlign: "bottom", align: "right" } },
    ON,
  )
  expect(added.ok).toBe(true)
  if (!added.ok || typeof added.result === "symbol") throw new Error("missing block")
  const block = added.result.block
  const update = (props: object) => store.actions.perform("@matomezu/box:block-update", { box, block, props }, ON)
  const last = () => (shape(store, box) as { blocks: object[] }).blocks.at(-1)
  expect(update({ text: "172.16.0.0/24" }).ok).toBe(true)
  expect(last()).toMatchObject({ align: "right", vAlign: "bottom" })
  expect(update({ vAlign: "middle" }).ok).toBe(false)
  expect(update({ vAlign: null }).ok).toBe(true)
  expect(last()).not.toHaveProperty("vAlign")
  expect(update({ vAlign: "bottom" }).ok).toBe(true)
  expect(store.actions.perform("@matomezu/box:box-valign-set", { box, vAlign: "top" }, ON).ok).toBe(true)
  expect(last()).not.toHaveProperty("vAlign")
  expect(last()).toMatchObject({ text: "172.16.0.0/24", align: "right" })
})

const ICON = "@matomezu/aws-icons:vpc"
const LONG_TEXT = "あ".repeat(60)
type Look = { icon?: string; vAlign: "top" | "bottom" }
// 文がちょうど入る高さの内包ボックス n1 を置いたストア
function fittedBox(blocks: { id: string; text: string; align: "left"; vAlign?: "top" | "bottom" }[], props: Look) {
  const store = sizedStore()
  const w = 140
  const h = headHeight(blocks, w, props)
  expect(placeBox(store, { at: { x: 100, y: 100 }, w, h, props, content: { blocks } }, "", ON).ok).toBe(true)
  return { store, w, h }
}

test("文の縦の位置を替えても、文が入りきらなくなる内包ボックスの大きさは変わらない（どのアクションでも同じ）", () => {
  const blocks = [{ id: "a", text: LONG_TEXT, align: "left" as const }]
  const changes = [
    ["@matomezu/box:box-valign-set", { box: "n1", vAlign: "top" }],
    ["@matomezu/paper:item-update", { item: "n1", props: { vAlign: "top" } }],
    ["@matomezu/box:block-update", { box: "n1", block: "a", props: { vAlign: "top" } }],
  ] as const
  for (const [action, args] of changes) {
    const { store, w, h } = fittedBox(blocks, { icon: ICON, vAlign: "bottom" })
    expect(store.actions.perform(action as never, args as never, ON as never).ok).toBe(true)
    expect(shape(store, "n1")).toMatchObject({ w, h })
    expect(boxTruncated(blocks, { w, h }, { icon: ICON, vAlign: "top" })).not.toBe(NOT_TRUNCATED)
  }
})

test("箱の位置が同じまま個別の位置だけを消しても、大きさは変わらない", () => {
  const { store, w, h } = fittedBox(
    [
      { id: "a", text: "A", align: "left" },
      { id: "b", text: "B", align: "left", vAlign: "bottom" },
    ],
    { vAlign: "top" },
  )
  expect(store.actions.perform("@matomezu/box:box-valign-set", { box: "n1", vAlign: "top" }, ON).ok).toBe(true)
  expect(shape(store, "n1")).toMatchObject({ w, h })
})

test("個別の位置だけを消したときも、子は文の側が替わった分だけ並びを崩さず移る", () => {
  const store = sizedStore()
  const blocks = [
    { id: "a", text: "A", align: "left" as const },
    { id: "b", text: "一\n二\n三", align: "left" as const, vAlign: "bottom" },
  ]
  expect(
    placeBox(store, { at: { x: 100, y: 100 }, w: 200, h: 300, props: { vAlign: "top" }, content: { blocks } }, "", ON)
      .ok,
  ).toBe(true)
  expect(placeBox(store, { at: { x: 30, y: 120 }, parent: "n1" }, "", ON).ok).toBe(true)
  const childY = () => (shape(store, "n1") as { shapes?: { y: number }[] }).shapes![0]!.y
  const before = childY()
  expect(store.actions.perform("@matomezu/box:box-valign-set", { box: "n1", vAlign: "top" }, ON).ok).toBe(true)
  const top = blocks.map(({ vAlign: _side, ...b }) => b)
  expect(childY() - before).toBe(headHeight(top, 200, {}) - headHeight(top.slice(0, 1), 200, {}))
})

test("子のある内包ボックスの上下を替えても、箱は子の移る分より余計に伸びない", () => {
  const store = sizedStore()
  const content = { blocks: [{ id: "a", text: "一\n二\n三\n四\n五", align: "left" as const }] }
  const props = { vAlign: "top" as const }
  expect(placeBox(store, { at: { x: 100, y: 100 }, w: 200, props, content }, "", ON).ok).toBe(true)
  expect(placeBox(store, { at: { x: 130, y: 220 }, parent: "n1" }, "", ON).ok).toBe(true)
  const height = () => (placedSize(TEXT_CATALOG, shape(store, "n1")) as { h: number }).h
  const before = height()
  expect(store.actions.perform("@matomezu/box:box-valign-set", { box: "n1", vAlign: "bottom" }, ON).ok).toBe(true)
  expect(height()).toBe(before)
})

test("アイコンと子のある内包ボックスは、box-valign-set でも item-update でも同じ形になる", () => {
  const change = (action: string, args: object, vAlign: "top" | "bottom") => {
    const store = sizedStore()
    const content = { blocks: [{ id: "a", text: LONG_TEXT, align: "left" as const }] }
    const props = { icon: ICON, vAlign: vAlign === "top" ? "bottom" : "top" }
    expect(placeBox(store, { at: { x: 100, y: 100 }, w: 160, props, content }, "", ON).ok).toBe(true)
    expect(placeBox(store, { at: { x: 30, y: 220 }, parent: "n1" }, "", ON).ok).toBe(true)
    expect(store.actions.perform(action as never, args as never, ON as never).ok).toBe(true)
    return shape(store, "n1")
  }
  for (const vAlign of ["top", "bottom"] as const)
    expect(change("@matomezu/box:box-valign-set", { box: "n1", vAlign }, vAlign)).toEqual(
      change("@matomezu/paper:item-update", { item: "n1", props: { vAlign } }, vAlign),
    )
})
