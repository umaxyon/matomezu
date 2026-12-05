// 書庫が対象のアクションが返す、AI 編集チケットの変え方と matomezu ペイロード: レコードが対象のアクションと同じく書き込みと一緒に送る。
// チケットの変え方には種類を書き、writes に書いた種類だけを通す
import { expect, test } from "bun:test"
import { z } from "zod"
import { USER } from "../../web/src/core/actor"
import { type BulkAction, performBulk } from "../../web/src/core/bulk"
import { buildCoreCatalog } from "../../web/src/core/core-catalog"
import { defineAction } from "../../web/src/core/def/action"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { worldOf } from "../../web/src/store/world"
import { BUILTIN_PARTS, CORE_CATALOG, newStore } from "../support"

const RECEIPT = "@matomezu/base:answer-receipt"
const MAIL = "@matomezu/base:mail"

// 書庫を変えずに、引数の種類のチケットを閉じ、ワークルームへ 1 通送るアクション（writes はアンサー控えだけ。種類を書けるよう base のアクションにする）
const SEND = defineAction({
  id: "@matomezu/base:t-send",
  title: "@matomezu/base:Move to trash",
  aiDescription: "Close a ticket and send a payload.",
  target: "library",
  permissionScope: "unknown",
  writes: [RECEIPT as never],
  args: z.strictObject({ subject: z.string() }),
  run: (library, args) => ({
    next: library,
    result: {},
    aiEditTickets: [{ subject: args.subject as never, book: "b", key: "k", outcome: "closed" as const }],
    payloads: [{ to: { workroom: "桜" }, text: "hi", noRecipient: "skip" as const }],
  }),
})
const center = CORE_CATALOG.controlCenters.get(BUILTIN_CONTROL_CENTER)!
const catalog = buildCoreCatalog({
  ...BUILTIN_PARTS,
  actions: [...BUILTIN_PARTS.actions, SEND],
  controlCenters: [{ ...center, actions: [...center.actions, SEND.id] as never }],
})
const step = (subject: string): BulkAction => ({
  action: SEND.id,
  args: { subject },
  newId: () => "n",
  now: "2026-12-05T00:00:00.000Z",
  today: "2026-12-05",
})
const bulk = (steps: BulkAction[]) =>
  performBulk(worldOf(newStore().state.getState()), steps, {
    catalog,
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja" as const,
    actor: USER,
  })

test("書庫が対象のアクションのチケットの変え方は、書いた種類のチケットとしてバルクの結果に載り、ペイロードも送る", () => {
  expect(bulk([step(RECEIPT)])).toMatchObject({
    ok: true,
    aiEditTickets: [{ subject: RECEIPT, change: { book: "b", key: "k", outcome: "closed" } }],
    payloads: [{ to: { workroom: "桜" }, text: "hi", plugin: "@matomezu/base" }],
  })
})

test("writes に書いていない種類のチケットを返せば断る", () => {
  expect(bulk([step(MAIL)])).toMatchObject({ ok: false, detail: expect.stringContaining("does not write") })
})
