// 常駐とつなぐホストクライアント（server.ts）: 中身を頼んだレコードを名乗り、届いたら行い、済んだら手放す
import { expect, test } from "bun:test"
import { WORKROOM } from "../../web/src/plugins/base/participant/workroom"
import { SAMPLE_BOOKS } from "../sample-books"
import { connected, dataOf, fakeServer, flush, place } from "./fake-server"

const REF = { subject: WORKROOM.id, id: "w1" }
const ROOM = { id: "w1", name: "A" }

async function windowWithRow() {
  const s = fakeServer({
    ...dataOf([SAMPLE_BOOKS[0]!]),
    settings: null,
    records: { [WORKROOM.id]: { w1: { id: "w1", "@unheld": true } } },
  })
  s.answer.holdRecords = refs =>
    refs.filter(r => r.id === "w1").map(r => ({ subject: r.subject, id: r.id, record: ROOM, version: 1 }))
  const c = await connected(s)
  await flush()
  const row = () => c.store.state.getState().records[WORKROOM.id]?.w1
  return { ...c, row }
}

test("頼んだレコードを名乗り、中身が届いてから行う。済んだら名乗りをやめ、無いレコードは名乗らず待たない", async () => {
  const { store, row, heldRecords } = await windowWithRow()
  const done: unknown[] = []
  store.actions.withRecordsOf([REF], () => done.push(row()))
  expect(done).toEqual([])
  await flush()
  expect(done).toEqual([ROOM])
  expect(heldRecords()).toContainEqual(["w1"])
  await flush()
  expect(heldRecords().at(-1)).toEqual([])
  expect(store.state.getState().askedRecords).toEqual([])
  const named = heldRecords().length
  store.actions.withRecordsOf([{ ...REF, id: "none" }], () => done.push("none"))
  expect(done).toEqual([ROOM, "none"])
  await flush()
  expect(heldRecords().length).toBe(named)
})

test("holdRecords は、返した関数を呼ぶまで名乗り続け、つなぎ直しても名乗り直す", async () => {
  const { store, row, heldRecords, emit, fail } = await windowWithRow()
  const release = store.actions.holdRecords([REF])
  const other = store.actions.holdRecords([REF])
  await flush()
  expect(row()).toEqual(ROOM)
  expect(heldRecords().at(-1)).toEqual(["w1"])
  release()
  release()
  await flush()
  expect(heldRecords().at(-1)).toEqual(["w1"])
  fail()
  emit("hello", { client: "c2" })
  await flush()
  expect(heldRecords().at(-1)).toEqual(["w1"])
  expect(row()).toEqual(ROOM)
  other()
  await flush()
  expect(heldRecords().at(-1)).toEqual([])
})

test("レコードだけを頼む名乗りには、ステージエントリを添えない", async () => {
  const { store, sent } = await windowWithRow()
  store.actions.withRecordsOf([REF], () => {})
  await flush()
  await flush()
  const holds = sent.filter(x => x.url === "api/hold")
  expect(holds.map(x => ["entries" in x, x.records])).toEqual([
    [true, []],
    [false, [REF]],
    [false, []],
  ])
})

test("まだ確かめられていないアクションがある間は、手放さない", async () => {
  const s = await windowWithRow()
  const release = s.store.actions.holdRecords([REF])
  await flush()
  s.answer.perform = () => null
  expect(place(s.store)).toMatchObject({ ok: true })
  await flush()
  release()
  await flush()
  expect(s.heldRecords().at(-1)).toEqual(["w1"])
  expect(s.row()).toEqual(ROOM)
})

test("名乗りの答えより先に、もっと新しい版の知らせが届いたら、古い答えで戻さない", async () => {
  const { store, row, emit, answer } = await windowWithRow()
  const newer = { ...ROOM, name: "B" }
  const answered = answer.holdRecords
  answer.holdRecords = refs => {
    if (refs.length > 0)
      emit("changed", {
        pages: [],
        folders: [],
        books: [],
        records: [{ ...REF, record: newer, version: 2 }],
      })
    return answered(refs)
  }
  store.actions.holdRecords([REF])
  await flush()
  expect(row()).toEqual(newer)
})
