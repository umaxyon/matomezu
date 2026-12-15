// 使い方のツアー「郵便の読み方」のツアー用データ: 並びの順に行うと、練習用の AI からの 2 通（読んだ物・ツアー用のブックを指すまだ読んでいない物）と質問、
// 人からの 1 通、送信箱の下書きが窓の中だけにでき、捨てると始める前に戻る。窓の中だけの書き込みの間でなければ作れない
import { expect, test } from "bun:test"
import { enumValuesOf } from "../../../web/src/core/enum"
import { backyardIdOf } from "../../../web/src/core/folders"
import { MAIL_TOUR } from "../../../web/src/plugins/base/mail"
import { TOUR_BOOK } from "../../../web/src/plugins/base/usage-tour"
import { USAGE_TOUR, type UsageTourData } from "../../../web/src/plugins/base/usage-tour/usage-tour"
import { SAMPLE_BOOKS } from "../../sample-books"
import { CORE_CATALOG, newStore, worldRows } from "../../support"

const BASE = "@matomezu/base:"
type Row = Record<string, unknown>

function started() {
  const store = newStore()
  const yards = [TOUR_BOOK.id, `${BASE}tickets-history`].map(yard => ({
    folderRole: "backyard",
    id: backyardIdOf(yard),
    backyard: yard,
    lineup: [],
  }))
  const w = worldRows(SAMPLE_BOOKS)
  store.receive(
    { pages: w.pages, folders: [...w.folders, ...yards], settings: {}, records: {}, counters: {} } as never,
    [],
  )
  const tourData = enumValuesOf(CORE_CATALOG, USAGE_TOUR.id)
    .filter(v => v.id === MAIL_TOUR.id)
    .flatMap(v => (v.data as UsageTourData).tourData ?? [])
  const rows = (kind: string) => Object.values(store.state.getState().records[BASE + kind] ?? {}) as Row[]
  return { store, tourData, rows }
}

test("ツアー用の郵便が区分ごとに 1 通以上でき、まだ読んでいない郵便はツアー用のブックのページを指し、捨てると残らない", () => {
  const { store, tourData, rows } = started()
  const records = structuredClone(store.state.getState().records)
  store.startWindowOnly()
  const made: Record<string, Row> = {}
  for (const action of tourData) {
    const done = store.actions.performById(action, { tour: MAIL_TOUR.id, made: { ...made } }, undefined)
    if (!done.ok) throw new Error(`${action}: ${JSON.stringify(done)}`)
    made[action] = ("result" in done ? done.result : {}) as Row
  }
  const ids = made[`${BASE}tour-mails-make`] as Record<string, string>
  const mail = (id: string | undefined) => rows("mail").find(m => m.id === id)
  const book = made[`${BASE}page-tour-book-make`]
  expect(mail(ids.unread)).toMatchObject({ senderKind: "ai", to: { book: book?.book, page: book?.page } })
  expect(mail(ids.unread)?.seenAt).toBeUndefined()
  expect(mail(ids.read)?.seenAt).toBeString()
  expect(mail(ids.person)).toMatchObject({ senderKind: "user" })
  expect(mail(ids.person)?.sender).toBeUndefined()
  expect(rows("outbox-letter")).toMatchObject([{ id: ids.draft, state: "draft" }])
  expect(rows("mail").filter(m => m.mail === `${BASE}question-mail`)).toHaveLength(1)
  // 届いた順の番号は重ならず、まだ読んでいない郵便が AI からの 2 通の新しい方
  const orders = rows("mail").map(m => m.order as number)
  expect(new Set(orders).size).toBe(4)
  expect(mail(ids.unread)?.order as number).toBeGreaterThan(mail(ids.read)?.order as number)
  store.dropWindowOnly()
  expect(store.state.getState().records).toEqual(records)
})

test("窓の中だけの書き込みの間でなければ、ツアー用の郵便は作れない", () => {
  const { store, rows } = started()
  const done = store.actions.performById(`${BASE}tour-mails-make`, { tour: MAIL_TOUR.id, made: {} }, undefined)
  expect(done.ok).toBe(false)
  expect(rows("mail")).toEqual([])
})
