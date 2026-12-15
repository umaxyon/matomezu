// 練習用の AI（participant/tour-ai.ts）と、その AI からの郵便（mail/subject.ts の tourMailAdded）: 窓の中だけの書き込みの間だけ作れ、捨てると本物だけが残る
import { expect, test } from "bun:test"
import type { ActionContext } from "../../../web/src/core/def/action"
import { MAIL_LETTER } from "../../../web/src/plugins/base/mail"
import { tourMailAdded } from "../../../web/src/plugins/base/mail/subject"
import { TOUR_AI_MAKE } from "../../../web/src/plugins/base/participant"
import { PAGE_TOUR } from "../../../web/src/plugins/base/usage-tour"
import { SAMPLE_BOOKS } from "../../sample-books"
import { actionCtx, newStore, worldRows } from "../../support"

const tour = { tour: PAGE_TOUR.id }
const b = (name: string) => `@matomezu/base:${name}`

function started() {
  const store = newStore()
  store.receive({ ...worldRows(SAMPLE_BOOKS), settings: {} }, [])
  const records = (subject: string) => Object.values(store.state.getState().records[b(subject)] ?? {}) as never[]
  return { store, records, make: () => store.actions.perform(TOUR_AI_MAKE.id, tour) }
}

test("練習用の AI はワークルームに入った参加者で、管理者がいなければ管理者の印を受け、捨てると残らない", () => {
  const { store, records, make } = started()
  expect(make()).toMatchObject({ ok: false, reason: "refused" })
  store.startWindowOnly()
  const done = make()
  if (!done.ok) throw new Error(JSON.stringify(done))
  const { participant, workroom } = done.result as { participant: string; workroom: string }
  expect(records("participant")).toMatchObject([{ id: participant, state: "joined", workroom }])
  expect(records("workroom")).toMatchObject([{ id: workroom }])
  expect(records("admin-mark")).toMatchObject([{ workroom, by: "auto" }])
  // 2 人めは名前が重ならず、管理者の印は動かない
  expect(make().ok).toBe(true)
  expect(new Set(records("workroom").map(w => (w as { name: string }).name)).size).toBe(2)
  expect(records("admin-mark")).toMatchObject([{ workroom }])
  store.dropWindowOnly()
  for (const subject of ["participant", "workroom", "admin-mark"]) expect(records(subject)).toEqual([])
})

test("管理者のワークルームが空室か、管理者を「なし」にしていても、練習用の AI が窓の中だけで管理者になる", () => {
  for (const mark of ["none", "empty-room"]) {
    const { store, records, make } = started()
    const was = { id: "admin", workroom: mark, by: "user" }
    store.receive({ ...worldRows(SAMPLE_BOOKS), settings: {}, records: { [b("admin-mark")]: { admin: was } } }, [])
    store.startWindowOnly()
    const done = make()
    if (!done.ok) throw new Error(JSON.stringify(done))
    expect(records("admin-mark")).toMatchObject([{ workroom: (done.result as { workroom: string }).workroom }])
    store.dropWindowOnly()
    expect(records("admin-mark")).toEqual([was] as never[])
  }
})

test("練習用の AI からの郵便は、送り手がその AI になり、続けて足すと後ろに届く。窓の中だけの書き込みの間でなければ断る", () => {
  let n = 0
  const ctx = { ...actionCtx(), inWindowOnly: true, number: () => ++n, keys: {} } as unknown as ActionContext
  const sender = { participant: "p", workroom: "w" }
  const mail = { mail: MAIL_LETTER.id, from: "AI", sentAt: ctx.now, props: {} }
  const sent = [tourMailAdded(ctx, sender, mail), tourMailAdded(ctx, sender, mail)]
  expect(sent).toMatchObject([
    { next: { senderKind: "ai", sender, order: 1 } },
    { next: { senderKind: "ai", sender, order: 2 } },
  ])
  const { inWindowOnly: _, ...outside } = ctx
  expect(tourMailAdded(outside as ActionContext, sender, mail)).toHaveProperty("declined")
})
