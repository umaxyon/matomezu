// 後読みフィールドを読むアクション: 中身を持っていないレコードなら常駐へ送り、送れない窓では、全部届いてから窓の中で行う
import { expect, test } from "bun:test"
import { z } from "zod"
import { unheldRecordOf } from "../../web/src/core/held-records"
import { defineMessages } from "../../web/src/core/i18n/messages"
import { BUILTIN } from "../../web/src/plugins"
import { pluginKit } from "../../web/src/store/kit"
import type { DoneBulk } from "../../web/src/store/state"
import { SAMPLE_BOOKS } from "../sample-books"
import { sizedStore, worldRows } from "../support"

const kit = pluginKit("memos", defineMessages({ Memo: { en: "Memo", ja: "メモ" } }))
const MEMO = kit.defineSubject({
  id: "memo",
  title: "Memo",
  aiDescription: "A memo.",
  record: z.strictObject({ id: z.string(), lane: z.string(), body: z.string() }),
  heldLater: { fields: ["body"] },
})
// 全部のレコードを確かめてから変える（後読みフィールドを読む）アクション
const MOVE = kit.defineAction({
  id: "memo-move",
  title: "Memo",
  aiDescription: "Moves a memo.",
  target: MEMO.id,
  args: z.strictObject({ lane: z.string() }),
  run: (now: unknown, { lane }: { lane: string }) => ({ next: { ...MEMO.record.parse(now), lane }, result: {} }),
  // 機能台帳の型（core/catalog.ts）に書き足さない、試しのプラグインの種類なので、型は通さない
} as never)
const memos = kit.plugin({ subjects: [MEMO], actions: [MOVE] })

const whole = { id: "n1", lane: "a", body: "長い本文" }
function setup() {
  const sent: DoneBulk[] = []
  const store = sizedStore({
    plugins: BUILTIN,
    added: [memos],
    observe: (bulk: DoneBulk) => {
      sent.push(bulk)
      return new Promise(() => {})
    },
  } as never)
  const receive = (row: unknown) =>
    store.receive({ ...worldRows(SAMPLE_BOOKS), settings: {}, records: { [MEMO.id]: { n1: row } } } as never, [])
  receive(unheldRecordOf(MEMO.heldLater, whole))
  const row = () => store.state.getState().records[MEMO.id]?.n1
  const move = () => store.actions.performById(MOVE.id as string, { lane: "b" }, { record: "n1" })
  return { store, sent, receive, row, move }
}

test("常駐へ送れる窓では、先に行わずに送る", async () => {
  const { sent, row, move } = setup()
  expect(move()).toMatchObject({ ok: true })
  expect(row()).toMatchObject({ lane: "a", "@unheld": true })
  await Bun.sleep(1)
  expect(sent).toHaveLength(1)
})

test("窓の中だけの書き込みの間は、中身が届いてから窓の中で行い、読み直しても残る。捨てたら手放す", async () => {
  const { store, sent, receive, row, move } = setup()
  store.startWindowOnly()
  const done = move() as { ok: true; confirmed: Promise<unknown> }
  expect(row()).toMatchObject({ lane: "a", "@unheld": true })
  receive(whole)
  expect(await done.confirmed).toMatchObject({ ok: true })
  expect(row()).toEqual({ ...whole, lane: "b" })
  receive(whole)
  expect(row()).toEqual({ ...whole, lane: "b" })
  expect(store.state.getState().askedRecords).toEqual([{ subject: MEMO.id, id: "n1" }])
  store.dropWindowOnly()
  expect(row()).toEqual(whole)
  expect(store.state.getState().askedRecords).toEqual([])
  expect(sent).toEqual([])
})

test("待つ間に窓の中だけの書き込みを捨てたら、あとで中身が届いても行わず、常駐へも送らない", async () => {
  const { store, sent, receive, row, move } = setup()
  store.startWindowOnly()
  const done = move() as { ok: true; confirmed: Promise<unknown> }
  store.dropWindowOnly()
  receive(whole)
  expect(await done.confirmed).toMatchObject({ ok: false })
  expect(row()).toEqual(whole)
  await Bun.sleep(1)
  expect(sent).toEqual([])
})
