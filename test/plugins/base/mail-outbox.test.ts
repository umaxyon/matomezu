// 送信箱のレター（ペアリングしたホストの利用者へ書いた手紙）: 送るとレターを「送った」にして受け手のホストの郵便の受け口へ 1 通を送り、届かなかったら下書きに戻す。
// 受け口は、そのホストの利用者が送った 1 通を手紙の郵便にし（送り手のホスト fromHost）、ほかへは何も送らない（利用者が見ていなくても受けるので）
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

test("送ると、送ったレターを作り、受け手のホストの受け口へ、画像を添えた 1 通を送る（届かなければ届かなかった結果でそのレターに戻る）", () => {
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

test("受け口は、ペアリングしたホストの利用者が送った 1 通を、そのホストを送り手にした手紙の郵便にする。そのホストの AI が送った物は受けない", () => {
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

test("郵便の受け口は、利用者が見ていなくても受けるレシーバー。手紙の郵便とレターは、添えた画像を指す", () => {
  expect(unattendedReceivers(CORE_CATALOG)).toEqual([RECEIVE])
  const mailDef = CORE_CATALOG.subjects.get(MAIL)!
  expect(mailDef.assetsOf?.({ mail: "@matomezu/base:letter", props: { images: [IMAGE] } })).toEqual([IMAGE])
  expect(CORE_CATALOG.subjects.get(OUTBOX)!.assetsOf?.({ images: [IMAGE] })).toEqual([IMAGE])
})

test("利用者が見ていなくても受けるレシーバーは、ビルトインプラグインだけが持てる（E328）", () => {
  const added: Plugin = { id: "@ex/u", actions: [{ ...MAIL_RECEIVE, id: "@ex/u:receive" } as never] }
  expect(() => assemble([...BUILTIN, added])).toThrow("E328")
})
