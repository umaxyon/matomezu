// 中身を渡して置く（item-place の content）: 中身は read_book のデータから id を除いた形で、id は土台が振る。大きさは中身から決まり、ほかの形は item-place の決まりで押す・断る

import { expect, test } from "bun:test"
import { pagesOf } from "../../../web/src/core/book"
import { idsIn } from "../../../web/src/core/ids"
import { shapesOf } from "../../../web/src/core/placed"
import type { Book } from "../../../web/src/core/schema/book"
import { GAP } from "../../../web/src/plugins/base/place/push"
import { NEST_BOX } from "../../../web/src/plugins/items/box/box"
import { placedHeight, placedWidth } from "../../../web/src/plugins/items/box/size"
import { LIST } from "../../../web/src/plugins/items/list/list"
import { ITEM_PLACE } from "../../../web/src/plugins/paper/placing/actions"
import { sizedStore } from "../../support"

type Store = ReturnType<typeof sizedStore>
const ON = { page: "p1" }
const page = (store: Store) => pagesOf(store.state.getState().books.b1 as Book)[0]!
const shape = (store: Store, id: string) => shapesOf(page(store)).find(s => s.id === id)!
const place = (store: Store, args: Record<string, unknown>) =>
  store.actions.perform(ITEM_PLACE.id, args as never, ON) as ReturnType<Store["actions"]["perform"]> & {
    result?: { item: string; at: { x: number; y: number } }
  }
const placedId = (done: ReturnType<typeof place>) => {
  if (!done.ok) throw new Error(`could not place: ${(done as { detail?: string }).detail}`)
  return done.result!.item
}
const TEXTS = [{ text: "一つ目のブロックの文" }, { text: "二\n三", lines: "single" }, { text: "四", lines: "wrap" }]

test("箱を blocks つきで置くと、ブロックに id が振られ、大きさは文から決まる。lines の wrap は block-add と同じく持たない", () => {
  const store = sizedStore()
  const done = place(store, { item: NEST_BOX.id, at: { x: 100, y: 100 }, content: { blocks: TEXTS } })
  const box = shape(store, placedId(done)) as { id: string; w: number; h: number; blocks: Record<string, unknown>[] }
  expect(box.blocks.map(b => b.text)).toEqual(TEXTS.map(b => b.text))
  expect(box.blocks.every(b => typeof b.id === "string" && b.id !== "")).toBe(true)
  expect(new Set(box.blocks.map(b => b.id)).size).toBe(3)
  expect(box.blocks[1]).toMatchObject({ lines: "single" })
  expect(box.blocks[2]).not.toHaveProperty("lines")
  const w = placedWidth(box.blocks as never)
  expect(box.w).toBe(w)
  expect(box.h).toBe(placedHeight(box.blocks as never, w))
  expect(done.result).toEqual({ item: box.id, at: { x: 100, y: 100 } } as never)
})

test("中身から決まる大きさで、右と下の形を押す。refuse なら押さずに断る", () => {
  const store = sizedStore()
  const right = placedId(place(store, { item: NEST_BOX.id, at: { x: 160, y: 100 }, w: 80, h: 60 }))
  const below = placedId(place(store, { item: NEST_BOX.id, at: { x: 100, y: 180 }, w: 80, h: 60 }))
  const content = {
    blocks: [{ text: "長い文で箱を横に広げるためのブロック" }, { text: "二" }, { text: "三" }, { text: "四" }],
  }
  const args = { item: NEST_BOX.id, at: { x: 40, y: 100 }, content }
  expect(place(store, { ...args, crowd: "refuse" }).ok).toBe(false)
  expect(shape(store, right)).toMatchObject({ x: 160, y: 100 })
  const box = shape(store, placedId(place(store, { ...args, crowd: "push" }))) as { w: number; h: number }
  expect(box.w).toBeGreaterThan(120)
  const pushed = shape(store, right)
  const pushedBelow = shape(store, below)
  expect(pushed.x >= 40 + box.w + GAP || pushed.y >= 100 + box.h + GAP).toBe(true)
  expect(pushedBelow.x >= 40 + box.w + GAP || pushedBelow.y >= 100 + box.h + GAP).toBe(true)
})

test("中身から決まる大きさが紙に収まらなければ、push でも断る", () => {
  const store = sizedStore()
  const many = Array.from({ length: 60 }, (_, i) => ({ text: `ブロック ${i}` }))
  const done = place(store, { item: NEST_BOX.id, at: { x: 100, y: 100 }, crowd: "push", content: { blocks: many } })
  expect(done.ok).toBe(false)
  expect((done as { detail?: string }).detail).toContain("does not fit on the paper")
})

test("リストを行つきで置ける（中身の id を振るのは形に依らない）。行の項目には id を振らない。チェックリストでないリストの行はチェックを持たない", () => {
  const store = sizedStore()
  const rows = [
    { item: "list.row", props: { caption: "一" } },
    { item: "list.row", props: { caption: "二", checked: true } },
  ]
  const done = place(store, { item: LIST.id, at: { x: 100, y: 100 }, content: { children: rows } })
  const list = shape(store, placedId(done)) as { children: { id: string; props: Record<string, unknown> }[] }
  expect(list.children.map(r => r.props.caption)).toEqual(["一", "二"])
  expect(list.children.every(r => typeof r.id === "string" && r.id !== "")).toBe(true)
  expect(list.children.every(r => !("id" in r.props))).toBe(true)
  expect(list.children[1]!.props).not.toHaveProperty("checked")
})

test("振った id は、ページの中のほかの id とも、置いた形の id とも重ならない", () => {
  const store = sizedStore()
  place(store, { item: NEST_BOX.id, at: { x: 400, y: 100 }, content: { blocks: [{ text: "先" }, { text: "先二" }] } })
  const before = idsIn(page(store).items)
  const id = placedId(place(store, { item: NEST_BOX.id, at: { x: 100, y: 300 }, content: { blocks: TEXTS } }))
  const ids = (shape(store, id) as { blocks: { id: string }[] }).blocks.map(b => b.id)
  expect(ids.some(b => before.includes(b) || b === id)).toBe(false)
})

test("id を書いた中身も受ける。ページの中の id と重なる id と、中身の中で前と重なる id は振り直す", () => {
  const store = sizedStore()
  const first = placedId(
    place(store, { item: NEST_BOX.id, at: { x: 400, y: 100 }, content: { blocks: [{ text: "先" }] } }),
  )
  const taken = (shape(store, first) as { blocks: { id: string }[] }).blocks[0]!.id
  const blocks = [
    { id: "mine", text: "書いた id" },
    { id: taken, text: "重なる id" },
    { id: "mine", text: "前と重なる id" },
  ]
  const id = placedId(place(store, { item: NEST_BOX.id, at: { x: 100, y: 300 }, content: { blocks } }))
  const ids = (shape(store, id) as { blocks: { id: string }[] }).blocks.map(b => b.id)
  expect(ids[0]).toBe("mine")
  expect(ids[1]).not.toBe(taken)
  expect(new Set(ids).size).toBe(3)
})

test("形の中身に無いフィールドと、中身の形に合わない中身は断る", () => {
  const store = sizedStore()
  expect(place(store, { item: NEST_BOX.id, content: { rows: [] } }).ok).toBe(false)
  expect(place(store, { item: NEST_BOX.id, content: { blocks: [{ text: "" }] } }).ok).toBe(false)
  expect(place(store, { item: NEST_BOX.id, content: { blocks: [{ text: "a", props: {} }] } }).ok).toBe(false)
})
