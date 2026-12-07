// プラグインの郵便を、アクションを行って確かめる: 郵便を writes に書いたアクション（レコードが対象の物も、書庫が対象の物も）は、自分の種類の郵便だけを書ける
// （認可ステップ mail-kind-owner。1 つずつの決まりは mail-owner.test.ts）。使うのはプラグイン API の mailAdded・mailNumbered・readsMailSender・MAIL_SENDER_SUBJECTS だけ
import { expect, test } from "bun:test"
import { type Actor, AI, USER } from "../../../web/src/core/actor"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import { performIn, type World } from "../../../web/src/core/perform-world"
import type { Records } from "../../../web/src/core/records"
import {
  definePlugin,
  MAIL,
  MAIL_SENDER_SUBJECTS,
  type Mail,
  mailAdded,
  mailNumbered,
  type NewMail,
  readsMailSender,
  z,
} from "../../../web/src/plugin-entry"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { MAIL_KIND_OWNER } from "../../../web/src/plugins/base/mail"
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
    const mail = args.send ? mailAdded(mailNumbered(ctx), args.send) : undefined
    if (mail && "declined" in mail) return mail
    return {
      next: { id: "card" },
      others: [...(mail ? [change(mail.next.id, mail.next)] : []), ...(args.others ?? [])],
      result: {},
    }
  },
}

// 同じ事を、書庫が対象で行うアクション（書庫は変えない）
const LIBRARY_SEND = {
  ...SEND,
  id: "post:library-send",
  target: "library",
  permissionScope: "unknown",
  reads: undefined,
  readsSubjects: () => MAIL_SENDER_SUBJECTS,
  run: (library: unknown, args: never, ctx: never) => {
    const done = SEND.run(undefined, args, ctx)
    return "declined" in done ? done : { ...done, next: library }
  },
}
// 郵便を読むと書き忘れた、書庫が対象のアクション
const BLIND_SEND = { ...LIBRARY_SEND, id: "post:blind-send", readsSubjects: () => [CARD.id] }

const catalogWith = (over: object) =>
  assemble(
    BUILTIN,
    [
      definePlugin({
        id: "post",
        subjects: [CARD],
        mails: [NEWS],
        actions: [SEND, LIBRARY_SEND, BLIND_SEND],
        ...over,
      } as never),
    ],
    BUILTIN_CONTROL_CENTER,
  ).catalog.core

const stored = (id: string, kind: string, order: number, over: Partial<Mail> = {}): Mail => ({
  ...mailOf(kind),
  id,
  order,
  senderKind: "ai",
  ...over,
})

// 書庫が対象のアクションは、コントロールセンターが 1 つずつ許す
function allowing(catalog: CoreCatalog): CoreCatalog {
  const center = catalog.controlCenters.get(BUILTIN_CONTROL_CENTER)
  if (!center) throw new Error("no control center")
  const actions = [...center.actions, LIBRARY_SEND.id, BLIND_SEND.id] as typeof center.actions
  return { ...catalog, controlCenters: new Map([[center.id, { ...center, actions }]]) }
}

// 郵便 mails の在る世界で SEND を行う
function send(args: object, mails: readonly Mail[] = [], actor: Actor = AI, action = SEND.id, records: Records = {}) {
  const s = newStore().state.getState()
  const world: World = {
    pages: s.pages,
    folders: s.folders,
    settings: s.settings,
    annotations: s.annotations,
    records: { ...s.records, ...records, [MAIL.id]: Object.fromEntries(mails.map(m => [m.id, m])) },
    counters: { [MAIL.id]: { mail: mails.length + 1 } },
  }
  return performIn(world, action, args, undefined, {
    catalog: allowing(catalogWith({})),
    controlCenter: BUILTIN_CONTROL_CENTER as never,
    lang: "en",
    newId: () => "freshmail1",
    now: "t",
    today: "2026-01-01",
    actor,
  })
}
const REFUSED = { ok: false, reason: "denied", permission: MAIL_KIND_OWNER.id }
const change = (id: string, record: unknown) => ({ subject: MAIL.id, id, record })

test("自分の種類の郵便は足せて、届いた順の番号と送り手の種類が付く。中身（props）も直せるが、消せない", () => {
  const done = send({ send: mailOf(NEWS.id) })
  expect(done).toMatchObject({ ok: true, counters: { [MAIL.id]: { mail: 2 } } })
  expect(done.ok && done.records?.find(r => r.subject === MAIL.id)?.record).toEqual(stored("freshmail1", NEWS.id, 1))
  const mine = stored("m1", NEWS.id, 1, { seenAt: "t" })
  expect(send({ others: [change("m1", { ...mine, props: { text: "y" } })] }, [mine]).ok).toBe(true)
  expect(send({ others: [change("m1", "removed")] }, [mine])).toMatchObject(REFUSED)
})

test("ほかのプラグインの種類の郵便は、足す・変える・消す・自分の種類に替えるのどれも断る", () => {
  const letter = stored("m1", LETTER, 1)
  expect(send({ send: mailOf(LETTER) })).toMatchObject(REFUSED)
  expect(send({ others: [change("m1", { ...letter, from: "y" })] }, [letter])).toMatchObject(REFUSED)
  expect(send({ others: [change("m1", "removed")] }, [letter])).toMatchObject(REFUSED)
  expect(send({ others: [change("m1", stored("m1", NEWS.id, 1))] }, [letter])).toMatchObject(REFUSED)
})

test("郵便箱の上限を超えて消える郵便は、ほかのプラグインの種類でも同じ書き込みで消える。アクションがほかの郵便を消すなら断る", () => {
  const full = Array.from({ length: 200 }, (_, i) => stored(`m${i}`, LETTER, i + 1, i === 5 ? { seenAt: "t" } : {}))
  const done = send({ send: mailOf(NEWS.id) }, full)
  expect(done.ok && done.records?.filter(r => r.record === "removed").map(r => r.id)).toEqual(["m5"])
  expect(send({ send: mailOf(NEWS.id), others: [change("m7", "removed")] }, full)).toMatchObject(REFUSED)
})

test("プラグインのアクションは、既読（見た時点と行き先を見た時点）を付けられない（行うのが利用者でも）", () => {
  const mine = stored("m1", NEWS.id, 1)
  for (const read of [{ seenAt: "t" }, { visitedAt: "t" }]) {
    const args = { others: [change("m1", { ...mine, ...read })] }
    expect(send(args, [mine])).toMatchObject(REFUSED)
    expect(send(args, [mine], USER)).toMatchObject(REFUSED)
  }
  expect(send({ send: mailOf(NEWS.id, { seenAt: "t" }) })).toMatchObject(REFUSED)
})

test("行き先のレコードの種類をどのスクリーンも見せないなら、送るときに断る", () => {
  const done = send({ send: mailOf(NEWS.id, { to: { kind: CARD.id, id: "card" } }) })
  expect(done).toMatchObject({ ok: false })
  expect(JSON.stringify(done)).toContain("is not a kind of record a screen shows")
})

test("writableBy に definersOf を書いた種類は、その種類の定義を足したプラグインが writes にだけ書ける（E058）", () => {
  const box = { ...CARD, id: "box:card", writableBy: { definersOf: "mails" } }
  const withBox = (over: object, action: object = {}) =>
    assemble(
      BUILTIN,
      [
        definePlugin({ id: "box", subjects: [box] } as never),
        definePlugin({
          id: "post",
          subjects: [CARD],
          mails: [NEWS],
          actions: [{ ...SEND, writes: [box.id], ...action }],
          ...over,
        } as never),
      ],
      BUILTIN_CONTROL_CENTER,
    )
  expect(() => withBox({})).not.toThrow()
  expect(() => withBox({ mails: [] })).toThrow(/E058/)
  expect(() => withBox({}, { target: box.id, writes: [] })).toThrow(/E058/)
})

// ワークルーム r1 と、そこに入っている参加者 p1
const JOINED = {
  "@matomezu/base:workroom": { r1: { id: "r1", name: "r1", bird: "suzume", createdAt: "t" } },
  "@matomezu/base:participant": {
    p1: {
      id: "p1",
      state: "joined",
      ai: "codex",
      model: "m",
      env: "wsl-linux",
      link: "l",
      workroom: "r1",
      requestedAt: "t",
      joinedAt: "t",
    },
  },
} as Records
const IN_R1: Actor = { kind: "ai", workroom: { id: "r1" } }
const mark = { participant: "p1", workroom: "r1", bird: "suzume" } as const

test("レコードが対象でも書庫が対象でも、参加している AI の送り手の印が付き、上限で消える変更提案郵便の AI 編集チケットは郵便の種類で直す", () => {
  const proposal = stored("m0", "@matomezu/base:proposal", 1, {
    props: { title: "x", body: "", book: "b1", changes: [{ action: "a", args: {} }], snapshot: {} },
  })
  const full = [proposal, ...Array.from({ length: 199 }, (_, i) => stored(`m${i + 1}`, LETTER, i + 2))]
  for (const action of [SEND.id, LIBRARY_SEND.id]) {
    const done = send({ send: mailOf(NEWS.id) }, full, IN_R1, action, JOINED)
    expect(done).toMatchObject({ ok: true, counters: { [MAIL.id]: { mail: 202 } } })
    if (!done.ok) continue
    expect(done.records?.filter(c => c.subject === MAIL.id).map(c => [c.id, c.record])).toEqual([
      ["freshmail1", stored("freshmail1", NEWS.id, 201, { sender: mark })],
      ["m0", "removed"],
    ])
    expect(done.aiEditTickets).toEqual([
      { subject: MAIL.id, book: "b1", key: "m0", outcome: "removed", cause: "limit" },
    ])
  }
})

test("書庫が対象のアクションも、ほかの種類の郵便は断る。郵便を読むと書き忘れて送り手の印が付かないなら断る", () => {
  expect(send({ send: mailOf(LETTER) }, [], AI, LIBRARY_SEND.id)).toMatchObject(REFUSED)
  expect(send({ send: mailOf(NEWS.id) }, [], IN_R1, BLIND_SEND.id, JOINED)).toMatchObject(REFUSED)
})

test("足す郵便の送り手が行った者と合わない・今ある郵便より前に届く・あとから送り手か順番を変えるなら断る", () => {
  const add = (over: Partial<Mail>, actor: Actor) =>
    send({ others: [change("n1", stored("n1", NEWS.id, 2, over))] }, [stored("m1", LETTER, 1)], actor, SEND.id, JOINED)
  expect(add({ sender: mark }, IN_R1).ok).toBe(true)
  expect(add({ senderKind: "user" }, USER).ok).toBe(true)
  expect(add({}, IN_R1)).toMatchObject(REFUSED) // 送り手の印が無い
  expect(add({ sender: { ...mark, workroom: "r2" } }, IN_R1)).toMatchObject(REFUSED)
  expect(add({ sender: mark, senderKind: "user" }, IN_R1)).toMatchObject(REFUSED)
  expect(add({ sender: mark, senderKind: "user" }, USER)).toMatchObject(REFUSED)
  expect(add({ senderKind: "user", fromHost: "h1" }, USER)).toMatchObject(REFUSED)
  expect(add({ sender: mark, order: 1 }, IN_R1)).toMatchObject(REFUSED)
  const mine = stored("m1", NEWS.id, 1)
  for (const over of [{ order: 9 }, { senderKind: "user" }, { sender: mark }, { fromHost: "h1" }])
    expect(send({ others: [change("m1", { ...mine, ...over })] }, [mine])).toMatchObject(REFUSED)
})
