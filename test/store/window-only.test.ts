// 窓の中だけの書き込み（startWindowOnly から dropWindowOnly まで）: 行ったアクションを常駐に送らず、画面の履歴にも入れず、常駐から読み直すたびに本物の上に行い直し、捨てたら消える
import { expect, test } from "bun:test"
import { HOME_ID } from "../../web/src/core/folders"
import type { DoneBulk } from "../../web/src/store/state"
import { SAMPLE_BOOKS } from "../sample-books"
import { newStore, worldRows } from "../support"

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
