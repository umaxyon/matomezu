// matomezu ペイロード（run が返す payloads）: レコードが対象のアクションが返せる。返せるのは利用者か、ワークルームに入っている AI のとき
import { expect, test } from "bun:test"
import { z } from "zod"
import { type Actor, AI, AI_NOT_JOINED, USER } from "../../web/src/core/actor"
import type { SubjectDef } from "../../web/src/core/def/subject"
import { performIn, type World } from "../../web/src/core/perform-world"
import { BUILTIN } from "../../web/src/plugins"
import { assemble, defineBuiltin, type Plugin } from "../../web/src/store/plugin"

const CARD = "@ex/pay:card"
const CENTER = "@ex/pay:center"
const title = "@matomezu/base:Language" as never
const SUBJECT: SubjectDef = {
  id: CARD,
  title,
  aiDescription: "a card",
  record: z.strictObject({ id: z.string().min(1) }),
} as never
const payload = { to: { workroom: "すずめ" }, text: "hello" }
const SEND = {
  id: "@ex/pay:card-add",
  title,
  aiDescription: "Add a card and send a payload.",
  target: CARD,
  args: z.strictObject({}),
  run: (_now: unknown, _args: unknown, ctx: { newId(): string }) => ({
    next: { id: ctx.newId() },
    result: {},
    payloads: [payload],
  }),
}
const receiver = (name: string, receivesFrom?: unknown) => ({
  id: `@ex/pay:${name}`,
  title,
  aiDescription: "Receive into a card.",
  target: CARD,
  receives: "messages",
  ...(receivesFrom === undefined ? {} : { receivesFrom }),
  args: z.strictObject({}),
  run: (_now: unknown, _args: unknown, ctx: { newId(): string }) => ({ next: { id: ctx.newId() }, result: {} }),
})
const OWN = receiver("own")
// 留守受けレシーバー（ペイロードを返そうとする）
const QUIET = {
  ...receiver("quiet"),
  unattended: true,
  run: (_now: unknown, _args: unknown, ctx: { newId(): string }) => ({
    next: { id: ctx.newId() },
    result: {},
    payloads: [payload],
  }),
}
const ASSET = (n: number) => n.toString(16).padStart(64, "0")
// 添えるアセット assets のレシーバー宛てを 1 通返すアクション
const sending = (assets: readonly string[]) => ({
  ...SEND,
  id: `@ex/pay:send-${assets.length}-${assets[0] ?? "none"}`,
  run: (_now: unknown, _args: unknown, ctx: { newId(): string }) => ({
    next: { id: ctx.newId() },
    result: {},
    payloads: [{ id: "p1", to: { receiver: OWN.id, hostId: "h1" }, args: {}, assets }],
  }),
})
const ASSETS_SENT = [
  sending(Array.from({ length: 10 }, (_, n) => ASSET(n + 1))),
  sending(Array.from({ length: 11 }, (_, n) => ASSET(n + 1))),
  sending([ASSET(1), ASSET(1)]),
  sending(["not-an-asset"]),
]
// payloads をそのまま返すアクション（名前 name）
const returning = (name: string, payloads: readonly unknown[]) => ({
  ...SEND,
  id: `@ex/pay:return-${name}`,
  run: (_now: unknown, _args: unknown, ctx: { newId(): string }) => ({
    next: { id: ctx.newId() },
    result: {},
    payloads,
  }),
})
const HOST_SENT = [
  returning("alias", [{ to: { workroom: "すずめ", host: "LB" }, text: "t" }]),
  returning("alias-receiver", [{ id: "p1", to: { receiver: "@ex/elsewhere:receive", host: "LB" }, args: {} }]),
  returning("both", [{ to: { workroom: "すずめ", host: "LB", hostId: "h1" }, text: "t" }]),
  returning("empty-alias", [{ to: { workroom: "すずめ", host: "" }, text: "t" }]),
  returning("alias-no-recipient", [{ to: { workroom: "すずめ", host: "LB" }, text: "t", noRecipient: "skip" }]),
  returning("report", [{ to: { workroom: "すずめ" }, text: "t", noRecipient: "report" }]),
  returning("unknown-no-recipient", [{ to: { workroom: "すずめ" }, text: "t", noRecipient: "drop" }]),
]
const NAMED = receiver("named", ["@ex/other"])
const ANY = receiver("any", "any")
const EX = {
  id: "@ex/pay",
  subjects: [SUBJECT],
  actions: [SEND, OWN, NAMED, ANY, QUIET, ...ASSETS_SENT, ...HOST_SENT],
  controlCenters: [{ id: CENTER, actions: [], subjects: [CARD] }],
} as unknown as Plugin
const catalog = assemble([...BUILTIN, defineBuiltin(EX as never)], [], CENTER).catalog.core
const empty: World = { pages: {}, folders: {}, settings: {}, annotations: {}, records: {}, counters: {} }
const run = (actor: Actor) =>
  performIn(empty, SEND.id as never, {}, undefined, {
    catalog,
    controlCenter: CENTER,
    lang: "en",
    newId: () => "c1",
    now: "2026-11-28T00:00:00.000Z",
    today: "2026-11-28",
    actor,
  })

test("利用者とワークルームに入っている AI なら、送る matomezu ペイロードを、返したアクションのプラグインを添えて結果に載せる（送り手は常駐が行った者から決める）", () => {
  expect(run(USER)).toMatchObject({ ok: true, payloads: [{ ...payload, plugin: "@ex/pay" }] })
  expect(run(AI)).toMatchObject({ ok: true, payloads: [{ ...payload, plugin: "@ex/pay" }] })
})

test("レシーバーは、receivesFrom の許すプラグインが送った 1 通だけを受ける（省けば同じプラグインだけ。名指しの並びには自分も入る）", () => {
  const receive = (id: string, plugin: string) =>
    performIn(empty, id as never, {}, undefined, {
      catalog,
      controlCenter: CENTER,
      lang: "en",
      newId: () => "c1",
      now: "2026-11-28T00:00:00.000Z",
      today: "2026-11-28",
      actor: USER,
      received: { envelope: "e1", from: { kind: "user" }, plugin },
    }).ok
  expect([receive(OWN.id, "@ex/pay"), receive(OWN.id, "@ex/other")]).toEqual([true, false])
  expect([receive(NAMED.id, "@ex/pay"), receive(NAMED.id, "@ex/other"), receive(NAMED.id, "@ex/third")]).toEqual([
    true,
    true,
    false,
  ])
  expect(receive(ANY.id, "@ex/third")).toBe(true)
})

test("ワークルームに入っていない AI は送れない（書けない AI は、アクションそのものを断られる）", () => {
  expect(run(AI_NOT_JOINED)).toMatchObject({ ok: false })
})

test("留守受けレシーバーは、matomezu ペイロードを返せない（返せば断る）", () => {
  const got = performIn(empty, QUIET.id as never, {}, undefined, {
    catalog,
    controlCenter: CENTER,
    lang: "en",
    newId: () => "c1",
    now: "2026-11-28T00:00:00.000Z",
    today: "2026-11-28",
    actor: USER,
    received: { envelope: "e1", from: { kind: "user" }, plugin: "@ex/pay" },
  })
  expect(got).toMatchObject({ ok: false, reason: "refused" })
})

test("レシーバー宛ての 1 通が添えるアセットは 10 個まで、重ならず、どれもアセットの id の形（外れれば断る）", () => {
  const sent = ASSETS_SENT.map(
    a =>
      performIn(empty, a.id as never, {}, undefined, {
        catalog,
        controlCenter: CENTER,
        lang: "en",
        newId: () => "c1",
        now: "2026-11-28T00:00:00.000Z",
        today: "2026-11-28",
        actor: USER,
      }).ok,
  )
  expect(sent).toEqual([true, false, false, false])
})

test("ほかのホストは hostId の代わりに host（ホストエイリアス）でも書け、そのホストのレシーバーは確かめない。両方・空・noRecipient を添えた物と、noRecipient の知らない値は断る", () => {
  const sent = HOST_SENT.map(
    a =>
      performIn(empty, a.id as never, {}, undefined, {
        catalog,
        controlCenter: CENTER,
        lang: "en",
        newId: () => "c1",
        now: "2026-11-28T00:00:00.000Z",
        today: "2026-11-28",
        actor: USER,
      }).ok,
  )
  expect(sent).toEqual([true, true, false, false, false, true, false])
})

test("留守受けレシーバーは、ビルトインプラグインだけが持てる（追加プラグインが書けば E328）", () => {
  expect(() =>
    assemble(BUILTIN, [{ id: "@ex/pay", subjects: [SUBJECT], actions: [QUIET] } as unknown as Plugin]),
  ).toThrow("E328")
})
