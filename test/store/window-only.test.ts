// 窓の中だけの書き込み（startWindowOnly から dropWindowOnly まで）: 行ったアクションを常駐に送らず、画面の履歴にも入れず、常駐から読み直すたびに本物の上に行い直し、捨てたら消える
import { expect, test } from "bun:test"
import { pagesOf } from "../../web/src/core/book"
import type { ActionDef } from "../../web/src/core/def/action"
import { HOME_ID, type PageRow, pageMetaRowOf } from "../../web/src/core/folders"
import { performIn } from "../../web/src/core/perform-world"
import type { Book } from "../../web/src/core/schema/book"
import type { DoneBulk } from "../../web/src/store/state"
import { SAMPLE_BOOKS } from "../sample-books"
import { actionCtx, libraryWith, newStore, worldRows } from "../support"

const titled = (store: ReturnType<typeof newStore>, title: string) =>
  Object.values(store.state.getState().books).find(b => b.title === title)?.id

function sending() {
  const sent: DoneBulk[] = []
  const store = newStore({
    observe: bulk => {
      sent.push(bulk)
      return new Promise(() => {}) // 確かめられないまま（送り途中）
    },
  })
  return { store, sent }
}

test("窓の中だけの書き込みは常駐に送らず、画面の履歴に入れず、読み直しても同じ id のまま本物の上に行い直し、捨てたら消える", async () => {
  const { store, sent } = sending()
  const world = { ...worldRows(SAMPLE_BOOKS), settings: {} }
  store.receive(world, [])
  // 始める前の本物の書き込み（送り途中のまま）
  expect(store.actions.perform("@matomezu/base:book-create", { into: HOME_ID, title: "本物" }).ok).toBe(true)
  store.startWindowOnly()
  expect(store.windowOnly()).toBe(true)
  // 始める前のアクションバルクは、始めたときに本物として送る
  expect(sent).toHaveLength(1)
  const historyBefore = store.state.getState().history
  expect(store.actions.perform("@matomezu/base:book-create", { into: HOME_ID, title: "窓だけ" }).ok).toBe(true)
  const made = titled(store, "窓だけ")
  expect(made).toBeDefined()
  await Bun.sleep(1)
  expect(sent).toHaveLength(1)
  expect(store.state.getState().history).toEqual(historyBefore)
  expect(store.state.getState().windowOnlyDone).toEqual(["@matomezu/base:book-create"])
  // 常駐がほかの本を足して知らせても、送り途中の本物を先に、窓の中だけの物をその上に行い直す（id は変わらない）
  const other = { id: "b-other", title: "ほかの本", lineup: [] }
  const changed = { ...worldRows([...SAMPLE_BOOKS, other]), settings: {} }
  store.receive(changed, sent)
  expect(titled(store, "ほかの本")).toBe("b-other")
  expect(titled(store, "本物")).toBeDefined()
  expect(titled(store, "窓だけ")).toBe(made)
  // 捨てると窓の中だけの物だけが消え、そのあとのアクションは本物として送る
  store.dropWindowOnly()
  expect(store.windowOnly()).toBe(false)
  expect(titled(store, "窓だけ")).toBeUndefined()
  expect(store.state.getState().windowOnlyDone).toEqual([])
  expect(titled(store, "本物")).toBeDefined()
  expect(titled(store, "ほかの本")).toBe("b-other")
  expect(store.actions.perform("@matomezu/base:book-create", { into: HOME_ID, title: "終わり" }).ok).toBe(true)
  await Bun.sleep(1)
  expect(sent).toHaveLength(2)
  expect(sent[1]?.map(a => a.action)).toEqual(["@matomezu/base:book-create"])
  // 捨てたあとに読み直しても、窓の中だけの物は戻らない
  store.receive(changed, sent)
  expect(titled(store, "窓だけ")).toBeUndefined()
})

test("ページもフォルダも変えずにレコードだけを足した窓の中だけの書き込みも、捨てたら消える", () => {
  const { store } = sending()
  store.receive({ ...worldRows(SAMPLE_BOOKS), settings: {} }, [])
  const { records, counters } = store.state.getState()
  store.startWindowOnly()
  const room = { name: "窓だけ", bird: "@matomezu/base:bird-kind-inko" }
  expect(store.actions.perform("@matomezu/base:workroom-add", room).ok).toBe(true)
  expect(store.state.getState().records).not.toEqual(records)
  store.dropWindowOnly()
  expect(store.state.getState().records).toEqual(records)
  expect(store.state.getState().counters).toEqual(counters)
})

test("同じ同期の流れの中で捨てて本物を行うと、捨てる前の物は窓の中に、あとの物は常駐に送る", async () => {
  const { store, sent } = sending()
  store.startWindowOnly()
  store.actions.perform("@matomezu/base:book-create", { into: HOME_ID, title: "窓だけ" })
  store.dropWindowOnly()
  store.actions.perform("@matomezu/base:book-create", { into: HOME_ID, title: "本物" })
  await Bun.sleep(1)
  expect(sent.map(b => b.map(a => (a.args as { title: string }).title))).toEqual([["本物"]])
  expect(titled(store, "窓だけ")).toBeUndefined()
})

test("知らせにレコードが無くても、窓の中だけで書いたレコードは捨てると消える", () => {
  const { store } = sending()
  const records = store.state.getState().records
  store.startWindowOnly()
  expect(store.actions.perform("@matomezu/taskboard:project-add", { name: "P" }).ok).toBe(true)
  expect(store.state.getState().records).not.toEqual(records)
  // records を言わない知らせ（今の値のまま扱う物）
  store.receive({ ...worldRows(SAMPLE_BOOKS), settings: {} }, [])
  store.dropWindowOnly()
  expect(store.state.getState().records).toEqual(records)
})

const BOOK_CREATE = "@matomezu/base:book-create"
// 書庫が対象の book-create を、定義を over で変えて持つ窓
function changedCreate(over: Partial<ActionDef>) {
  const { store, sent } = sending()
  const actions = store.catalog.core.actions as Map<string, ActionDef>
  actions.set(BOOK_CREATE, { ...(actions.get(BOOK_CREATE) as ActionDef), ...over })
  return { store, sent, create: () => store.actions.perform(BOOK_CREATE, { into: HOME_ID, title: "窓だけ" }) }
}

test("windowOnly のアクションは、窓の中だけの書き込みの間だけ行え、読み直しても残る。ほかの間と常駐（performIn）は断る", async () => {
  const { store, sent, create } = changedCreate({ windowOnly: true })
  const world = { ...worldRows(SAMPLE_BOOKS), settings: {} }
  store.receive(world, [])
  expect(create()).toMatchObject({ ok: false, reason: "refused" })
  store.startWindowOnly()
  expect(create().ok).toBe(true)
  const made = titled(store, "窓だけ")
  expect(made).toBeDefined()
  await Bun.sleep(1)
  store.receive(world, [])
  expect(titled(store, "窓だけ")).toBe(made)
  store.dropWindowOnly()
  expect(titled(store, "窓だけ")).toBeUndefined()
  expect(create()).toMatchObject({ ok: false, reason: "refused" })
  await Bun.sleep(1)
  expect(sent).toEqual([])
  const host = { ...libraryWith(SAMPLE_BOOKS), settings: {}, annotations: {}, records: {}, counters: {} }
  const ctx = actionCtx({ catalog: store.catalog.core })
  expect(performIn(host, BOOK_CREATE, { into: HOME_ID, title: "常駐" }, undefined, ctx)).toMatchObject({
    ok: false,
    reason: "refused",
  })
})

test("readsPages が答えたブックの中身が在れば、ほかのページの中身が無くても窓で行い、そのブックの中身が無ければ常駐に送る", async () => {
  const [first, second] = SAMPLE_BOOKS.map(b => b.id) as [string, string]
  for (const [reads, inWindow] of [
    [first, true],
    [second, false],
  ] as const) {
    const { store, sent, create } = changedCreate({ readsPages: () => [reads] })
    const rows = worldRows(SAMPLE_BOOKS)
    const held = new Set(pagesOf(SAMPLE_BOOKS[0] as Book).map(p => p.id))
    const pages = (rows.pages as PageRow[]).map(p => (held.has(p.id) ? p : pageMetaRowOf(p)))
    store.receive({ ...rows, pages, settings: {} }, [])
    expect(create().ok).toBe(true)
    // 窓で行えば、すぐ窓に在る。送っただけなら、常駐の答えを待つ
    expect(titled(store, "窓だけ") !== undefined).toBe(inWindow)
    await Bun.sleep(1)
    expect(sent).toHaveLength(1)
  }
})
