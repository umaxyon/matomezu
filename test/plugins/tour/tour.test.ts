// ツアー郵便（@matomezu/tour）: AI が tour-offer でツアーを郵便で送り、利用者が初めて終えたとき tour-report が終わり方を残して送った AI に知らせる。
// 送った AI は、初めて終えるまで利用者を待つ。tour-withdraw で取り下げると見られなくなる。郵便を書く決まり（自分の種類だけ・props だけ・消せない）と、
// 外のプラグインが足しても郵便箱の上限を base のフォローステップが守ること
import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import { type PerformedIn, performIn, type World } from "../../../web/src/core/perform-world"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import { withCounters, withRecords } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { awaitingMailsFrom, awaitsUserReadsOf } from "../../../web/src/plugins/base/mail/awaits"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import { MAIL } from "../../../web/src/plugins/base/mail/subject"
import { PARTICIPANT } from "../../../web/src/plugins/base/participant"
import { TOUR_OFFER, TOUR_REPORT, TOUR_WITHDRAW } from "../../../web/src/plugins/tour/actions"
import { TOUR_MAIL, type TourMailProps } from "../../../web/src/plugins/tour/mail"
import { CORE_CATALOG } from "../../support"

type Done = PerformedIn & { result?: Record<string, unknown>; payloads?: readonly { text: string; to: unknown }[] }
const SPOTS = [{ text: "ここが郵便箱です", landmark: "@matomezu/base:mailbox-button" }, { text: "おわり" }]

function world() {
  let w: World = { pages: {}, folders: {}, settings: {}, annotations: {}, records: {}, counters: {} }
  let n = 0
  const act = (actor: Actor, action: string, args: unknown, on?: { record: string }) => {
    const done = performIn(w, action, args, on, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => `n${++n}`,
      now: "2026-12-07T00:00:00.000Z",
      today: "2026-12-07",
      actor,
    }) as Done
    if (done.ok)
      w = {
        ...w,
        ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
        counters: withCounters(w.counters, done.counters),
      }
    return done
  }
  const room = (act(USER, "@matomezu/base:workroom-add", { name: "桜", bird: "inko" }).result as { workroom: string })
    .workroom
  // ワークルームに入っている参加者（郵便の送り手を決めるのに要る）
  w = {
    ...w,
    records: withRecords(w.records, [
      {
        subject: PARTICIPANT.id,
        id: "p1",
        record: {
          id: "p1",
          state: "joined",
          ai: "claude",
          model: "m",
          env: "e",
          sessionName: "",
          link: "l-p1",
          workroom: room,
          requestedAt: "2026-12-01T00:00:00Z",
          joinedAt: "2026-12-01T00:00:00Z",
        },
      },
    ]),
  }
  const ai: Actor = { kind: "ai", workroom: { id: room } }
  const mails = () => Object.values(w.records[MAIL.id] ?? {}) as Mail[]
  const mail = (id: string) => w.records[MAIL.id]?.[id] as Mail
  const props = (id: string) => mail(id).props as TourMailProps
  const awaiting = () =>
    awaitingMailsFrom(
      CORE_CATALOG,
      readerOf(CORE_CATALOG, sourceOf(w.records), awaitsUserReadsOf(CORE_CATALOG)),
      mails(),
      room,
    )
  const offer = () => act(ai, TOUR_OFFER.id, { title: "郵便の見方", spots: SPOTS })
  return { act, ai, room, mails, mail, props, awaiting, offer, set: (next: World) => (w = next), get: () => w }
}

test("AI が送ると、スポットを持つツアー郵便が届き、送った AI は初めて終えるまで利用者を待つ", () => {
  const { offer, props, mail, awaiting } = world()
  const done = offer()
  expect(done).toMatchObject({ ok: true })
  const id = (done.result as { mail: string }).mail
  expect(mail(id)).toMatchObject({ mail: TOUR_MAIL.id, from: "桜", senderKind: "ai" })
  expect(props(id)).toEqual({ title: "郵便の見方", spots: SPOTS, state: "offered" })
  expect(awaiting().map(m => m.id)).toEqual([id])
})

test("利用者は送れず、指せないランドマークのスポットは断る", () => {
  const { act, ai } = world()
  expect(act(USER, TOUR_OFFER.id, { title: "t", spots: SPOTS })).toMatchObject({ ok: false })
  expect(act(ai, TOUR_OFFER.id, { title: "t", spots: [{ text: "x", landmark: "@ex/nothing:here" }] })).toMatchObject({
    ok: false,
  })
})

test("初めて終えると、終わり方と見た数を残して送った AI に知らせ、待つのを終える。見直して終えても何も変えず、知らせない", () => {
  const { act, offer, props, awaiting } = world()
  const id = (offer().result as { mail: string }).mail
  const first = act(USER, TOUR_REPORT.id, { outcome: "stopped", seen: 1 }, { record: id })
  expect(first).toMatchObject({ ok: true })
  expect(first.payloads?.[0]).toMatchObject({ to: { workroom: "桜" } })
  expect(first.payloads?.[0]?.text).toContain("stopped partway")
  expect(first.payloads?.[0]?.text).toContain("seeing 1 of 2 spots")
  expect(props(id)).toMatchObject({ state: "stopped", seen: 1 })
  expect(awaiting()).toEqual([])
  const again = act(USER, TOUR_REPORT.id, { outcome: "finished", seen: 2 }, { record: id })
  expect(again).toMatchObject({ ok: true })
  expect(again.payloads).toBeUndefined()
  expect(props(id)).toMatchObject({ state: "stopped", seen: 1 })
})

test("送った AI が取り下げると押せない今になり、待つのを終える。ほかのワークルームの AI と利用者は取り下げられない", () => {
  const { act, ai, offer, props, awaiting } = world()
  const id = (offer().result as { mail: string }).mail
  expect(act({ kind: "ai", workroom: { id: "other" } }, TOUR_WITHDRAW.id, {}, { record: id })).toMatchObject({
    ok: false,
  })
  expect(act(USER, TOUR_WITHDRAW.id, {}, { record: id })).toMatchObject({ ok: false })
  expect(act(ai, TOUR_WITHDRAW.id, {}, { record: id })).toMatchObject({ ok: true })
  expect(props(id).state).toBe("withdrawn")
  expect(awaiting()).toEqual([])
  // 取り下げたあとに終えても、何も変えない
  expect(act(USER, TOUR_REPORT.id, { outcome: "finished", seen: 2 }, { record: id })).toMatchObject({ ok: true })
  expect(props(id).state).toBe("withdrawn")
})

test("ツアーのアクションは、ほかの種類の郵便を直せない", () => {
  const { act, ai, mails } = world()
  act(ai, "@matomezu/base:mail-send", { from: "桜", title: "手紙" })
  const letter = mails()[0] as Mail
  expect(act(ai, TOUR_WITHDRAW.id, {}, { record: letter.id })).toMatchObject({ ok: false })
})

test("外のプラグインが足しても、郵便箱は 200 通まで（base のフォローステップが古い既読から消す）", () => {
  const { offer, mails, get, set } = world()
  const old = Array.from({ length: 200 }, (_, i) => ({
    id: `m${i}`,
    mail: "@matomezu/base:letter",
    from: "a",
    sentAt: "t",
    order: i + 1,
    senderKind: "ai",
    props: { title: `t${i}`, body: "" },
    ...(i === 5 ? { seenAt: "t" } : {}),
  }))
  const w = get()
  set({
    ...w,
    records: { ...w.records, [MAIL.id]: Object.fromEntries(old.map(m => [m.id, m])) },
    counters: { ...w.counters, [MAIL.id]: { mail: 200 } },
  })
  expect(offer()).toMatchObject({ ok: true })
  expect(mails()).toHaveLength(200)
  expect(mails().some(m => m.id === "m5")).toBe(false)
})
