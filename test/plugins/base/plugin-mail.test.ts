// 郵便の種類を定義したプラグインの郵便: アクションの writes に郵便を書けば、自分の種類の郵便だけを書ける（認可ステップ own-mail）。
// 郵便の種類を定義しないプラグインは、台帳アセンブルで断る。使うのはプラグイン API の mailAdded と readsMailSender だけ
import { expect, test } from "bun:test"
import { type Actor, AI, USER } from "../../../web/src/core/actor"
import { performIn, type World } from "../../../web/src/core/perform-world"
import {
  definePlugin,
  MAIL,
  type Mail,
  mailAdded,
  type NewMail,
  readsMailSender,
  z,
} from "../../../web/src/plugin-entry"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { OWN_MAIL } from "../../../web/src/plugins/base/mail"
import { assemble } from "../../../web/src/store/plugin"
import { newStore } from "../../support"

const title = "@matomezu/base:Language"
const CARD = { id: "post:card", title, aiDescription: "c", record: z.strictObject({ id: z.string().min(1) }) }
const NEWS = { id: "post:news", aiDescription: "n", props: z.strictObject({ text: z.string() }) }
const LETTER = "@matomezu/base:letter"

const mailOf = (kind: string, over: Partial<NewMail> = {}): NewMail => ({
  mail: kind,
  from: "post",
  sentAt: "t",
  props: kind === LETTER ? { title: "x", body: "" } : { text: "x" },
  ...over,
})

// カードを足し、引数の郵便 send を mailAdded で足し、引数の変え方 others をそのまま返すアクション
const SEND = {
  id: "post:send",
  title,
  aiDescription: "s",
  target: CARD.id,
  writes: [MAIL.id],
  reads: (_: unknown, actor: Actor) => readsMailSender(actor),
  args: z.strictObject({ send: z.unknown().optional(), others: z.array(z.unknown()).optional() }),
  run: (_: unknown, args: { send?: NewMail; others?: unknown[] }, ctx: never) => {
    const mail = args.send ? mailAdded(ctx, args.send) : { others: [], aiEditTickets: [] }
    if ("declined" in mail) return mail
    return {
      next: { id: "card" },
      others: [...mail.others, ...(args.others ?? [])],
      result: {},
      aiEditTickets: mail.aiEditTickets,
    }
  },
}

const catalogWith = (over: object) =>
  assemble(
    BUILTIN,
    [definePlugin({ id: "post", subjects: [CARD], mails: [NEWS], actions: [SEND], ...over } as never)],
    BUILTIN_CONTROL_CENTER,
  ).catalog.core

const stored = (id: string, kind: string, order: number, over: Partial<Mail> = {}): Mail => ({
  ...mailOf(kind),
  id,
  order,
  senderKind: "ai",
  ...over,
})

// 郵便 mails の在る世界で SEND を行う
function send(args: object, mails: readonly Mail[] = [], actor: Actor = AI) {
  const s = newStore().state.getState()
  const world: World = {
    pages: s.pages,
    folders: s.folders,
    settings: s.settings,
    annotations: s.annotations,
    records: { ...s.records, [MAIL.id]: Object.fromEntries(mails.map(m => [m.id, m])) },
    counters: { [MAIL.id]: { mail: mails.length + 1 } },
  }
  return performIn(world, SEND.id, args, undefined, {
    catalog: catalogWith({}),
    controlCenter: BUILTIN_CONTROL_CENTER as never,
    lang: "en",
    newId: () => "freshmail1",
    now: "t",
    today: "2026-01-01",
    actor,
  })
}
const REFUSED = { ok: false, reason: "denied", permission: OWN_MAIL.id }
const change = (id: string, record: unknown) => ({ subject: MAIL.id, id, record })

test("自分の種類の郵便は足せて、届いた順の番号と送り手の種類が付く。変える・消すもできる", () => {
  const done = send({ send: mailOf(NEWS.id) })
  expect(done).toMatchObject({ ok: true, counters: { [MAIL.id]: { mail: 2 } } })
  expect(done.ok && done.records?.find(r => r.subject === MAIL.id)?.record).toEqual(stored("freshmail1", NEWS.id, 1))
  const mine = stored("m1", NEWS.id, 1, { seenAt: "t" })
  expect(send({ others: [change("m1", { ...mine, props: { text: "y" } })] }, [mine]).ok).toBe(true)
  expect(send({ others: [change("m1", "removed")] }, [mine]).ok).toBe(true)
})

test("ほかのプラグインの種類の郵便は、足す・変える・消す・自分の種類に替えるのどれも断る", () => {
  const letter = stored("m1", LETTER, 1)
  expect(send({ send: mailOf(LETTER) })).toMatchObject(REFUSED)
  expect(send({ others: [change("m1", { ...letter, from: "y" })] }, [letter])).toMatchObject(REFUSED)
  expect(send({ others: [change("m1", "removed")] }, [letter])).toMatchObject(REFUSED)
  expect(send({ others: [change("m1", stored("m1", NEWS.id, 1))] }, [letter])).toMatchObject(REFUSED)
})

test("郵便箱の上限を超えて消える郵便は、ほかのプラグインの種類でも同じ書き込みで消える。上限で消える物でない郵便は断る", () => {
  const full = Array.from({ length: 200 }, (_, i) => stored(`m${i}`, LETTER, i + 1, i === 5 ? { seenAt: "t" } : {}))
  const done = send({ send: mailOf(NEWS.id) }, full)
  expect(done.ok && done.records?.filter(r => r.record === "removed").map(r => r.id)).toEqual(["m5"])
  expect(send({ send: mailOf(NEWS.id), others: [change("m7", "removed")] }, full)).toMatchObject(REFUSED)
})

test("既読（見た時点と行き先を見た時点）を付けるのは利用者だけ", () => {
  const mine = stored("m1", NEWS.id, 1)
  for (const read of [{ seenAt: "t" }, { visitedAt: "t" }]) {
    const args = { others: [change("m1", { ...mine, ...read })] }
    expect(send(args, [mine])).toMatchObject(REFUSED)
    expect(send(args, [mine], USER).ok).toBe(true)
  }
  expect(send({ send: mailOf(NEWS.id, { seenAt: "t" }) })).toMatchObject(REFUSED)
})

test("行き先のレコードの種類をどのスクリーンも見せないなら、送るときに断る", () => {
  const done = send({ send: mailOf(NEWS.id, { to: { kind: CARD.id, id: "card" } }) })
  expect(done).toMatchObject({ ok: false })
  expect(JSON.stringify(done)).toContain("is not a kind of record a screen shows")
})

test("郵便の種類を定義しないプラグインは郵便を writes に書けず、定義したプラグインも対象には書けない（E058）", () => {
  expect(() => catalogWith({})).not.toThrow()
  expect(() => catalogWith({ mails: [] })).toThrow(/E058/)
  expect(() => catalogWith({ actions: [{ ...SEND, target: MAIL.id, writes: [] }] })).toThrow(/E058/)
})
