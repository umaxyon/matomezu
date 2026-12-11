// クラスの箱とテーブルの箱を置き、行を足す・変える・消す・動かす。行につないだ線（接点パート）と、同じ向きの線の本数
import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { pageItemsOf, shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import type { OpRow } from "../../../../web/src/plugins/items/class-er/model"
import { classLayout, classParts, headHeight } from "../../../../web/src/plugins/items/class-er/size"
import { type newStore, sizedStore } from "../../../support"

type Store = ReturnType<typeof newStore>
interface Row {
  id: string
  props: Record<string, unknown>
}
interface BoxData {
  id: string
  w?: number
  attrs: Row[]
  ops: Row[]
  columns: Row[]
}
type LineData = { props: { exitPart?: string; enterPart?: string } }
const page = (store: Store) => pagesOf(store.state.getState().books.b1 as Book)[0]!
const shape = (store: Store, id: string) => shapesOf(page(store)).find(s => s.id === id) as unknown as BoxData
const lines = (store: Store) =>
  pageItemsOf(page(store)).filter(i => i.item === "@matomezu/line:connector-line") as unknown as LineData[]
const act = (store: Store, id: string, args: Record<string, unknown>) =>
  store.actions.perform(id as "@matomezu/class-er:row-add", args as never, { page: "p1" })
const place = (store: Store, item: "class" | "table", x: number, props: Record<string, unknown>) =>
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: `@matomezu/class-er:shape-${item}`, at: { x, y: 100 }, props },
    { page: "p1" },
  )
const rowOf = (r: { ok: boolean; result?: unknown }) => (r.result as { row: string }).row

test("箱の高さは見出しと行の数から決まり、ステレオタイプの分も空ける（簡略でも同じ）", () => {
  const empty = classLayout({ props: { name: "A", stereotype: "" } })
  const two = classLayout({
    props: { name: "A", stereotype: "interface" },
    attrs: [{ id: "a", item: "class-er.attr", props: { name: "x", type: "", access: "private", static: false } }],
    ops: [],
  })
  expect(two.h - empty.h).toBe(headHeight("interface") - headHeight("") + 18)
  expect(
    classParts({
      props: { name: "A", stereotype: "" },
      attrs: [],
      ops: [{ id: "o", item: "class-er.op" } as unknown as OpRow],
    }),
  ).toEqual([{ id: "o", y: classLayout({ props: { name: "A", stereotype: "" } }).opsTop + 4, h: 18 }])
})

test("行を足す・変える・動かす・消す。行の id は変わらず、足すと文字の幅まで広がる", () => {
  const store = sizedStore()
  expect(place(store, "class", 100, { name: "User" }).ok).toBe(true)
  const box = shapesOf(page(store))[0]!.id
  const w0 = (shape(store, box).w as number | undefined) ?? 0
  const id = rowOf(
    act(store, "@matomezu/class-er:row-add", { box, section: "attrs", props: { name: "id", type: "int" } }),
  )
  const email = rowOf(
    act(store, "@matomezu/class-er:row-add", {
      box,
      section: "ops",
      props: { name: "findByEmailAddressAndStatus", params: "email: String, status: Status", type: "User" },
    }),
  )
  expect(shape(store, box).attrs.map(r => r.id)).toEqual([id])
  expect(shape(store, box).w).toBeGreaterThan(w0)
  expect(act(store, "@matomezu/class-er:row-update", { box, row: id, props: { static: true } }).ok).toBe(true)
  expect(shape(store, box).attrs[0]!.props).toMatchObject({ name: "id", type: "int", static: true })
  const two = rowOf(act(store, "@matomezu/class-er:row-add", { box, section: "attrs", props: { name: "name" } }))
  expect(act(store, "@matomezu/class-er:row-move", { box, row: two, before: id }).ok).toBe(true)
  expect(shape(store, box).attrs.map(r => r.id)).toEqual([two, id])
  expect(act(store, "@matomezu/class-er:row-move", { box, row: two, before: email }).ok).toBe(false)
  expect(act(store, "@matomezu/class-er:row-remove", { box, rows: [two] }).ok).toBe(true)
  expect(shape(store, box).attrs.map(r => r.id)).toEqual([id])
  expect(act(store, "@matomezu/class-er:row-add", { box, section: "columns", props: { name: "x" } }).ok).toBe(false)
})

test("行が違えば同じ向きの線を 2 本引ける。同じ行の組の 2 本目は断る。行を消すと線は箱の端に戻る", () => {
  const store = sizedStore()
  place(store, "table", 100, { name: "orders" })
  place(store, "table", 500, { name: "users" })
  const [orders, users] = shapesOf(page(store)).map(s => s.id) as [string, string]
  const created = rowOf(
    act(store, "@matomezu/class-er:row-add", {
      box: orders,
      section: "columns",
      props: { name: "created_by", key: "fk" },
    }),
  )
  const updated = rowOf(
    act(store, "@matomezu/class-er:row-add", {
      box: orders,
      section: "columns",
      props: { name: "updated_by", key: "fk" },
    }),
  )
  const pk = rowOf(
    act(store, "@matomezu/class-er:row-add", { box: users, section: "columns", props: { name: "id", key: "pk" } }),
  )
  const connect = (exitPart: string) =>
    store.actions.perform(
      "@matomezu/line:line-connect",
      { from: orders, to: users, props: { exitPart, enterPart: pk } },
      { page: "p1" },
    )
  expect(connect(created).ok).toBe(true)
  expect(connect(updated).ok).toBe(true)
  expect(connect(created).ok).toBe(false)
  expect(act(store, "@matomezu/class-er:row-remove", { box: orders, rows: [updated] }).ok).toBe(true)
  const parts = lines(store).map(l => l.props.exitPart)
  expect(parts).toEqual([created, undefined])
})

test("箱を写すと、写した線の接点パートも写した行を指す", () => {
  const store = sizedStore()
  place(store, "class", 100, { name: "Node" })
  const box = shapesOf(page(store))[0]!.id
  const a = rowOf(act(store, "@matomezu/class-er:row-add", { box, section: "attrs", props: { name: "next" } }))
  const b = rowOf(act(store, "@matomezu/class-er:row-add", { box, section: "ops", props: { name: "walk" } }))
  expect(
    store.actions.perform(
      "@matomezu/line:line-connect",
      { from: box, to: box, props: { exitPart: a, enterPart: b } },
      { page: "p1" },
    ).ok,
  ).toBe(true)
  const dup = store.actions.perform("@matomezu/base:page-duplicate", { page: "p1" }, { book: "b1" })
  expect(dup.ok).toBe(true)
  const copy = pagesOf(store.state.getState().books.b1 as Book)[1]!
  const copied = shapesOf(copy as never)[0] as unknown as BoxData
  const line = pageItemsOf(copy as never).find(i => i.item === "@matomezu/line:connector-line") as unknown as LineData
  expect(line.props.exitPart).toBe(copied.attrs[0]!.id)
  expect(line.props.enterPart).toBe(copied.ops[0]!.id)
  expect(copied.attrs[0]!.id).not.toBe(a)
})
