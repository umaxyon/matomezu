// 送信箱のレター（ペアリングしたホストの利用者へ書いた手紙）: 送るとレターを「送った」にして受け手のホストの郵便を受けるレシーバーへ 1 通を送り、届かなかったら下書きに戻す。
// このレシーバーは、そのホストの利用者が送った 1 通を手紙の郵便にし（送り手のホスト fromHost）、ほかへは何も送らない（留守受けレシーバーなので）
import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import { assetsInUse } from "../../../web/src/core/assets"
import type { Received } from "../../../web/src/core/def/payload"
import { unattendedReceivers } from "../../../web/src/core/hosts"
import { performIn } from "../../../web/src/core/perform-world"
import { NO_SETTINGS } from "../../../web/src/core/settings"
import { OUTBOX_SENT_MAX } from "../../../web/src/plugins/base/mail/outbox-letter"
import { worldOf } from "../../../web/src/store/world"
import { actionCtx, CORE_CATALOG, newStore } from "../../support"

const SEND = "@matomezu/base:outbox-letter-send"
const KEEP = "@matomezu/base:outbox-letter-keep"
const RECEIVE = "@matomezu/base:mail-receive"
const UNDELIVERED = "@matomezu/base:outbox-letter-undelivered"
const OUTBOX = "@matomezu/base:outbox-letter"
const MAIL = "@matomezu/base:mail"
const HOST = "a".repeat(64)
const IMAGE = "b".repeat(64)

const ctxOf = (actor: Actor, received?: Received) =>
  actionCtx({ lang: "ja", now: "2026-12-02T00:00:00.000Z", actor, ...(received ? { received } : {}) })

test("送ると、送ったレターを作り、受け手のホストの郵便を受けるレシーバーへ、画像を添えた 1 通を送る（届かなければ届かなかった結果でそのレターに戻る）", () => {
  const world = worldOf(newStore().state.getState())
  const done = performIn(
    world,
    SEND,
    { addressee: HOST, title: "崩れ", body: "見て", images: [IMAGE] },
    undefined,
    ctxOf(USER),
  )
  expect(done).toMatchObject({
    ok: true,
    records: [
      { subject: OUTBOX, record: { addressee: HOST, title: "崩れ", body: "見て", images: [IMAGE], state: "sent" } },
    ],
    payloads: [
      {
        to: { receiver: RECEIVE, hostId: HOST },
        args: { title: "崩れ", body: "見て", images: [IMAGE] },
        assets: [IMAGE],
        undelivered: { receiver: UNDELIVERED, on: "n1" },
      },
    ],
  })
})

test("届かなかった結果で、送ったレターは理由を添えて下書きに戻り、下書きは直して送り直せる。送ったレターは送り直せない", () => {
  const store = newStore()
  const perform = store.actions.perform as (
    id: string,
    args: unknown,
    on?: { record: string },
  ) => {
    ok: boolean
    result?: unknown
  }
  const sent = perform(SEND, { addressee: HOST, title: "崩れ", body: "" })
  expect(sent.ok).toBe(true)
  const id = (sent.result as { letter: string }).letter
  expect(perform(SEND, { addressee: HOST, title: "崩れ 2", body: "" }, { record: id }).ok).toBe(false)
  const back = performIn(
    worldOf(store.state.getState()),
    UNDELIVERED,
    { envelope: "e1", reason: "unreachable" },
    { record: id },
    ctxOf(USER, { envelope: "e1", from: { kind: "matomezu" }, plugin: "@matomezu/base" }),
  )
  expect(back).toMatchObject({
    ok: true,
    records: [{ subject: OUTBOX, record: { state: "draft", undelivered: "unreachable" } }],
  })
  // 下書きに戻った物は、on で指して直して送れる
  const was = worldOf(store.state.getState())
  const drafted = back.ok ? back.records?.[0]?.record : undefined
  const draft = performIn(
    { ...was, records: { ...was.records, [OUTBOX]: { ...was.records[OUTBOX], [id]: drafted } } },
    SEND,
    { addressee: HOST, title: "崩れ 2", body: "" },
    { record: id },
    ctxOf(USER),
  )
  expect(draft.ok).toBe(true)
})

test("郵便を受けるレシーバーは、ペアリングしたホストの利用者が送った 1 通を、そのホストを送り手にした手紙の郵便にする。そのホストの AI が送った物は受けない", () => {
  const world = worldOf(newStore().state.getState())
  const host: Actor = { kind: "paired-host", hostId: HOST }
  const args = { title: "崩れ", body: "見て", images: [IMAGE] }
  const fromUser = performIn(
    world,
    RECEIVE,
    args,
    undefined,
    ctxOf(host, { envelope: "e1", from: { kind: "user", hostId: HOST }, plugin: "@matomezu/base" }),
  )
  expect(fromUser).toMatchObject({
    ok: true,
    records: [
      { subject: MAIL, record: { mail: "@matomezu/base:letter", senderKind: "user", fromHost: HOST, props: args } },
    ],
  })
  const fromAI = performIn(
    world,
    RECEIVE,
    args,
    undefined,
    ctxOf(host, { envelope: "e2", from: { kind: "ai", workroom: "w", hostId: HOST }, plugin: "@matomezu/base" }),
  )
  expect(fromAI.ok).toBe(false)
})

test("郵便を受けるレシーバーは、留守受けレシーバー。手紙の郵便とレターは、添えた画像を指す", () => {
  expect(unattendedReceivers(CORE_CATALOG)).toEqual([
    RECEIVE,
    "@matomezu/workflow:workflow-receive",
    "@matomezu/model-trial:trial-request-returned",
  ])
  const mailDef = CORE_CATALOG.subjects.get(MAIL)!
  const letter = { mail: "@matomezu/base:letter", props: { title: "t", body: "", images: [IMAGE] } }
  expect(mailDef.assetsOf?.(letter, CORE_CATALOG)).toEqual([IMAGE])
  expect(CORE_CATALOG.subjects.get(OUTBOX)!.assetsOf?.({ images: [IMAGE] }, CORE_CATALOG)).toEqual([IMAGE])
})

test("郵便が添えた画像は、どの種類でも種類の shown が答えた物を残す。機能台帳に無い種類の郵便があれば、数えきれていない（消さない）", () => {
  const letterDef = CORE_CATALOG.mails.get("@matomezu/base:letter")!
  const PHOTO = "@ex/p:photo"
  const photo = {
    ...letterDef,
    id: PHOTO,
    shown: { title: () => "p", images: (p: { images?: string[] }) => p.images ?? [] },
  }
  const catalog = { ...CORE_CATALOG, mails: new Map([...CORE_CATALOG.mails, [PHOTO, photo]]) }
  const mail = (id: string, kind: string) => ({ id, mail: kind, props: { title: "t", body: "", images: [IMAGE] } })
  expect(assetsInUse(catalog, [], NO_SETTINGS, { [MAIL]: { m1: mail("m1", PHOTO) } }, [])).toEqual({
    ids: [IMAGE],
    sure: true,
  })
  expect(assetsInUse(CORE_CATALOG, [], NO_SETTINGS, { [MAIL]: { m1: mail("m1", PHOTO) } }, []).sure).toBe(false)
})

test("送ったレターは OUTBOX_SENT_MAX 通まで残し、超えたら古い「送った」から消す。下書きは消さない", () => {
  const store = newStore()
  const perform = store.actions.perform as (
    id: string,
    args: unknown,
    on?: { record: string },
  ) => { ok: boolean; result?: unknown }
  const draft = perform("@matomezu/base:outbox-letter-keep", { title: "", body: "書きかけ" })
  expect(draft.ok).toBe(true)
  const sent: string[] = []
  for (let n = 1; n <= OUTBOX_SENT_MAX + 1; n++) {
    const done = perform(SEND, { addressee: HOST, title: `崩れ ${n}`, body: "" })
    expect(done.ok).toBe(true)
    sent.push((done.result as { letter: string }).letter)
  }
  const letters = store.state.getState().records[OUTBOX] ?? {}
  const states = Object.values(letters).map(l => (l as { state: string }).state)
  expect(states.filter(s => s === "sent")).toHaveLength(OUTBOX_SENT_MAX)
  expect(states.filter(s => s === "draft")).toHaveLength(1)
  expect(letters[sent[0]!]).toBeUndefined()
  expect(letters[sent[OUTBOX_SENT_MAX]!]).toBeDefined()
})

test("書きかけは、送り先と題が無くても下書きに入れられ、下書きを書き換えられる。送ったレターは書き換えない", () => {
  const store = newStore()
  const perform = store.actions.perform as (
    id: string,
    args: unknown,
    on?: { record: string },
  ) => { ok: boolean; result?: unknown }
  const kept = perform("@matomezu/base:outbox-letter-keep", { title: "", body: "", images: [IMAGE] })
  expect(kept.ok).toBe(true)
  const id = (kept.result as { letter: string }).letter
  expect(
    perform("@matomezu/base:outbox-letter-keep", { addressee: HOST, title: "崩れ", body: "" }, { record: id }).ok,
  ).toBe(true)
  expect(store.state.getState().records[OUTBOX]?.[id]).toMatchObject({ addressee: HOST, title: "崩れ", state: "draft" })
  // 送り先と題が無い下書きは送れない
  expect(perform(SEND, { title: "", body: "" }, { record: id }).ok).toBe(false)
  expect(perform(SEND, { addressee: HOST, title: "崩れ", body: "" }, { record: id }).ok).toBe(true)
  expect(perform("@matomezu/base:outbox-letter-keep", { title: "変える", body: "" }, { record: id }).ok).toBe(false)
})

test("答えが無く届いたか分からないレターは、送り先も中身も同じまま送り直すときだけ、前の封筒の id で送る", () => {
  const ATTACHMENT = {
    kind: "page",
    title: "図",
    file: "c".repeat(64),
    pages: 1,
    size: 1,
    images: 0,
    uses: {},
    attachedAt: "2026-12-01T00:00:00.000Z",
  }
  const letter = {
    id: "l1",
    addressee: HOST,
    title: "崩れ",
    body: "本文",
    images: [IMAGE],
    state: "sent",
    writtenAt: "2026-12-01T00:00:00.000Z",
  }
  const was = worldOf(newStore().state.getState())
  const on = (record: unknown, id: string, args: unknown, received?: Received) => {
    const done = performIn(
      { ...was, records: { ...was.records, [OUTBOX]: { l1: record } } } as typeof was,
      id,
      args,
      { record: "l1" },
      ctxOf(USER, received),
    )
    if (!done.ok) throw new Error(JSON.stringify(done))
    return { record: done.records?.find(r => r.subject === OUTBOX)?.record, payload: done.payloads?.[0]?.id }
  }
  const undelivered = (record: unknown, envelope: string, reason: string) =>
    on(
      record,
      UNDELIVERED,
      { envelope, reason },
      { envelope: "u1", from: { kind: "matomezu" }, plugin: "@matomezu/base" },
    ).record
  const same = { addressee: HOST, title: "崩れ", body: "本文", images: [IMAGE] }

  expect(undelivered(letter, "e1", "unreachable")).not.toHaveProperty("unanswered")
  const draft = undelivered(letter, "e1", "no-answer")
  expect(draft).toMatchObject({ state: "draft", undelivered: "no-answer", unanswered: "e1" })

  // 同じ中身: 前の id で送る。そのあとほかの理由で届かなくても、1 度目は届いているかもしれないので持ち続ける
  const again = on(draft, SEND, same)
  expect(again.payload).toBe("e1")
  expect(undelivered(again.record, "e1", "unreachable")).toMatchObject({ undelivered: "unreachable", unanswered: "e1" })
  expect(on(draft, KEEP, same).record).toMatchObject({ unanswered: "e1" })

  // どれか 1 つでも変えたら別の 1 通: 新しい id で送り、下書きに入れても前の id は残さない
  const others = [
    { ...same, addressee: "d".repeat(64) },
    { ...same, title: "崩れ 2" },
    { ...same, body: "本文 2" },
    { ...same, images: [] },
    { ...same, attachment: ATTACHMENT },
  ]
  for (const args of others) {
    const sent = on(draft, SEND, args)
    expect(sent.payload).toBeString()
    expect(sent.payload).not.toBe("e1")
    expect(sent.record).not.toHaveProperty("unanswered")
    expect(on(draft, KEEP, args).record).not.toHaveProperty("unanswered")
  }
})
