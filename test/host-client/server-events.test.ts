// 常駐とつなぐホストクライアント（server.ts）: 常駐からの知らせ: 同じ流れのアクションバルク、ほかから変わったブック、ゴミ箱、ページごとの知らせ、形と版の確かめ
import { expect, test } from "bun:test"
import { pagesOf } from "../../web/src/core/book"
import { HOME_ID, TRASH_ID } from "../../web/src/core/folders"
import type { Book } from "../../web/src/core/schema/book"
import { drawingPage, testBook } from "../lineup"
import { SAMPLE_BOOKS } from "../sample-books"
import {
  b1With,
  connected,
  dataOf,
  fakeServer,
  flush,
  itemsOf,
  p1With,
  pageChangedOf,
  place,
  removedOf,
} from "./fake-server"

test("読み直す前の窓が運んだ知らせと書きかけを、読んだ物に添え、つなぐ前に読み直すときは書きかけを運び直す（形に合わない所は添えない）", async () => {
  const notice = { moved: [{ code: "W027", type: "ex2:flow", count: 2 }], returned: 1 } as const
  const unfinished = [{ plugin: "ex", on: { page: "p1" }, form: "answer", text: "書きかけ", base: "" }]
  const server = fakeServer()
  server.carry(JSON.stringify({ notice, unfinished: [...unfinished, { plugin: "ex", text: 1 }] }))
  const loading = server.host.load()
  server.emit("hello", { client: "c1" })
  const loaded = await loading
  expect(loaded.unreadableNotice).toEqual(notice)
  expect(loaded.unfinished).toEqual(unfinished)
  // インスタンスとつなぐ前に読み直す窓（起動エラーの画面）は、運ばれた書きかけを運び直す
  server.host.reload()
  expect(JSON.parse(server.carries().at(-1) ?? "{}").unfinished).toEqual(unfinished)
  const broken = fakeServer()
  broken.carry("{")
  const again = broken.host.load()
  broken.emit("hello", { client: "c1" })
  const read = await again
  expect(read.unreadableNotice).toBeUndefined()
  expect(read.unfinished).toBeUndefined()
})

test("同じ流れで行ったアクションは、振った id と並べて、1 つのアクションバルクとして、つながりの id と順の番号を添えて常駐に送る", async () => {
  const { store, sent } = await connected()
  sent.length = 0
  place(store)
  place(store)
  await flush()
  place(store)
  await flush()
  const item = { action: "@matomezu/paper:item-place", on: { page: "p1" }, lang: "ja" }
  expect(sent.filter(x => x.url === "api/perform")).toEqual([
    expect.objectContaining({
      actions: [expect.objectContaining({ ...item, ids: ["n1"] }), expect.objectContaining({ ...item, ids: ["n2"] })],
      client: "c1",
      seq: 1,
      key: "k1",
    }),
    expect.objectContaining({ actions: [expect.objectContaining({ ids: ["n3"] })], seq: 2, key: "k2" }),
  ])
})

test("ほかから変わったブックの上で、まだ確かめられていない自分のアクションを行い直す。自分の番号が返ると確かめ終わり", async () => {
  const { store, emit } = await connected()
  place(store)
  await Promise.resolve()
  expect(itemsOf(store)).toEqual(["n1"])
  emit("changed", pageChangedOf(b1With("o1"), "p1", 2, { client: "c2", seq: 5 }))
  expect(itemsOf(store)).toEqual(["o1", "n1"])
  emit("changed", pageChangedOf(b1With("o1", "n1"), "p1", 3, { client: "c1", seq: 1 }))
  expect(itemsOf(store)).toEqual(["o1", "n1"])
  // 確かめ終わったアクションは、ほかから変わったブックの上でも行い直さない
  emit("changed", pageChangedOf(b1With("o1"), "p1", 4, { client: "c2", seq: 6 }))
  expect(itemsOf(store)).toEqual(["o1"])
})

test("ゴミ箱に入ったブックはゴミ箱へ分け、消したと届いたブックは一覧から外れる（ほかのブックは同じ値のまま）", async () => {
  const { store, emit } = await connected(fakeServer({ ...dataOf(SAMPLE_BOOKS.slice(0, 3)), settings: null }))
  const bin = {
    folderRole: "trash",
    id: TRASH_ID,
    lineup: [{ kind: "book", id: "b1", trashed: "2026-10-29T00:00:00.000Z", from: [HOME_ID] }],
  }
  emit("changed", { pages: [], folders: [{ id: TRASH_ID, folder: bin, version: 1 }], books: ["b1"] })
  expect("b1" in store.state.getState().books).toBe(false)
  expect(store.state.getState().trash.b1?.id).toBe("b1")
  emit("changed", removedOf(b1With()))
  expect("b1" in store.state.getState().trash).toBe(false)
  // ゴミ箱に入っていないブックも、ページとフォルダが消えたと届けば外れる
  const before = store.state.getState().books
  emit("changed", removedOf(SAMPLE_BOOKS[1]!))
  const after = store.state.getState().books
  expect(Object.keys(after)).toEqual(["b3"])
  expect(after.b3).toBe(before.b3 as Book)
  expect(store.state.getState().trash).toEqual({})
})

test("ページ 1 枚だけが変わった知らせでは、そのページだけが入れ替わり、同じブックのほかのページとほかのブックは同じ値のまま", async () => {
  const p2 = drawingPage("p2", { title: "ページ 2" })
  const two = testBook("b1", "2 ページ", [p1With(), p2])
  const { store, emit } = await connected(fakeServer({ ...dataOf([two, SAMPLE_BOOKS[1]!]), settings: null }))
  const before = store.state.getState().books
  emit("changed", pageChangedOf(testBook("b1", "2 ページ", [p1With("x"), p2]), "p1", 2))
  const after = store.state.getState().books
  expect(itemsOf(store)).toEqual(["x"])
  expect(pagesOf(after.b1 as Book)[0]).not.toBe(pagesOf(before.b1 as Book)[0]!)
  expect(pagesOf(after.b1 as Book)[1]).toBe(pagesOf(before.b1 as Book)[1]!)
  expect(after.b2).toBe(before.b2 as Book)
})

test("形の合わない知らせは捨て、あとの知らせは受け続ける", async () => {
  const { store, emit } = await connected()
  emit("changed", { pages: [{ version: 2 }], folders: [], books: ["b1"] })
  emit("changed", pageChangedOf(b1With("x"), "p1", 3))
  expect(itemsOf(store)).toEqual(["x"])
})

test("古い版の知らせは使わない（版はページごと。ブックのフォルダの版は進まない）", async () => {
  const { store, emit } = await connected()
  emit("changed", pageChangedOf(b1With("x"), "p1", 3))
  emit("changed", pageChangedOf(b1With("old"), "p1", 2))
  expect(itemsOf(store)).toEqual(["x"])
})
