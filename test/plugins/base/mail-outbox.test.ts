// 送信箱のレター（ペアリングしたホストの利用者へ書いた手紙）: 送るとレターを「送った」にして受け手のホストの郵便を受けるレシーバーへ 1 通を送り、届かなかったら下書きに戻す。
// このレシーバーは、そのホストの利用者が送った 1 通を手紙の郵便にし（送り手のホスト fromHost）、ほかへは何も送らない（留守受けレシーバーなので）
import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import type { Received } from "../../../web/src/core/def/action"
import { unattendedReceivers } from "../../../web/src/core/hosts"
import { performIn } from "../../../web/src/core/perform-world"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { MAIL_RECEIVE } from "../../../web/src/plugins/base/mail"
import { assemble, type Plugin } from "../../../web/src/store/plugin"
import { worldOf } from "../../../web/src/store/world"
import { CORE_CATALOG, newStore } from "../../support"

const SEND = "@matomezu/base:letter-send"
const RECEIVE = "@matomezu/base:mail-receive"
const UNDELIVERED = "@matomezu/base:letter-undelivered"
const OUTBOX = "@matomezu/base:outbox-letter"
const MAIL = "@matomezu/base:mail"
const HOST = "a".repeat(64)
const IMAGE = "b".repeat(64)

const ctxOf = (actor: Actor, received?: Received) => ({
  catalog: CORE_CATALOG,
  controlCenter: BUILTIN_CONTROL_CENTER,
  lang: "ja" as const,
  newId: (() => {
    let n = 0
    return () => `n${++n}`
  })(),
  now: "2026-12-02T00:00:00.000Z",
  today: "2026-12-02",
  actor,
  ...(received ? { received } : {}),
})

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
  expect(unattendedReceivers(CORE_CATALOG)).toEqual([RECEIVE])
  const mailDef = CORE_CATALOG.subjects.get(MAIL)!
  expect(mailDef.assetsOf?.({ mail: "@matomezu/base:letter", props: { images: [IMAGE] } })).toEqual([IMAGE])
  expect(CORE_CATALOG.subjects.get(OUTBOX)!.assetsOf?.({ images: [IMAGE] })).toEqual([IMAGE])
})

test("留守受けレシーバーは、ビルトインプラグインだけが持てる（E328）", () => {
  const added: Plugin = { id: "@ex/u", actions: [{ ...MAIL_RECEIVE, id: "@ex/u:receive" } as never] }
  expect(() => assemble([...BUILTIN, added])).toThrow("E328")
})

test("送ったレターは 200 通まで残し、超えたら古い「送った」から消す。下書きは消さない", () => {
  const store = newStore()
  const perform = store.actions.perform as (
    id: string,
    args: unknown,
    on?: { record: string },
  ) => { ok: boolean; result?: unknown }
  const draft = perform("@matomezu/base:letter-keep", { title: "", body: "書きかけ" })
  expect(draft.ok).toBe(true)
  const sent: string[] = []
  for (let n = 1; n <= 201; n++) {
    const done = perform(SEND, { addressee: HOST, title: `崩れ ${n}`, body: "" })
    expect(done.ok).toBe(true)
    sent.push((done.result as { letter: string }).letter)
  }
  const letters = store.state.getState().records[OUTBOX] ?? {}
  const states = Object.values(letters).map(l => (l as { state: string }).state)
  expect(states.filter(s => s === "sent")).toHaveLength(200)
  expect(states.filter(s => s === "draft")).toHaveLength(1)
  expect(letters[sent[0]!]).toBeUndefined()
  expect(letters[sent[200]!]).toBeDefined()
})

test("書きかけは、送り先と題が無くても下書きに入れられ、下書きを書き換えられる。送ったレターは書き換えない", () => {
  const store = newStore()
  const perform = store.actions.perform as (
    id: string,
    args: unknown,
    on?: { record: string },
  ) => { ok: boolean; result?: unknown }
  const kept = perform("@matomezu/base:letter-keep", { title: "", body: "", images: [IMAGE] })
  expect(kept.ok).toBe(true)
  const id = (kept.result as { letter: string }).letter
  expect(perform("@matomezu/base:letter-keep", { addressee: HOST, title: "崩れ", body: "" }, { record: id }).ok).toBe(
    true,
  )
  expect(store.state.getState().records[OUTBOX]?.[id]).toMatchObject({ addressee: HOST, title: "崩れ", state: "draft" })
  // 送り先と題が無い下書きは送れない
  expect(perform(SEND, { title: "", body: "" }, { record: id }).ok).toBe(false)
  expect(perform(SEND, { addressee: HOST, title: "崩れ", body: "" }, { record: id }).ok).toBe(true)
  expect(perform("@matomezu/base:letter-keep", { title: "変える", body: "" }, { record: id }).ok).toBe(false)
})
