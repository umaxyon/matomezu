// 使い方のツアーの間だけの、練習用の AI とのやり取り: チケットを作り、問いのページを置き、アンサーシートを開き、利用者が答えてサブミットし、閉じてよいかを尋ねる。
// 本物のブックの中身を持たない窓でも窓の中だけで進み、常駐へは何も送らず、捨てると始める前のデータに戻る
import { expect, test } from "bun:test"
import { backyardIdOf, type PageRow, pageMetaRowOf } from "../../../web/src/core/folders"
import { PAGE_TOUR } from "../../../web/src/plugins/base/usage-tour"
import type { DoneBulk } from "../../../web/src/store/state"
import { SAMPLE_BOOKS } from "../../sample-books"
import { newStore, worldRows } from "../../support"

const BASE = "@matomezu/base:"
const TICKET = "@matomezu/taskboard:ticket"

// 本物の AI のワークルームと、本物のプロジェクトがある窓（ページはメタだけ）
function started() {
  const sent: DoneBulk[] = []
  const store = newStore({
    observe: bulk => {
      sent.push(bulk)
      return new Promise(() => {})
    },
  })
  const perform = (action: string, args: unknown, on?: { record: string }) => {
    const done = store.actions.performById(action, args, on as never)
    if (!done.ok) throw new Error(`${action}: ${JSON.stringify(done)}`)
    return ("result" in done ? done.result : {}) as Record<string, string>
  }
  const rows = (records: object) => {
    const w = worldRows(SAMPLE_BOOKS)
    const yard = `${BASE}tickets-history`
    const folders = [...w.folders, { folderRole: "backyard", id: backyardIdOf(yard), backyard: yard, lineup: [] }]
    return { pages: (w.pages as PageRow[]).map(pageMetaRowOf), folders, settings: {}, records, counters: {} } as never
  }
  store.receive(rows({}), [])
  perform(`${BASE}workroom-add`, { name: "本物", bird: `${BASE}bird-kind-inko` })
  const { project } = perform("@matomezu/taskboard:project-add", { name: "本物" })
  const real = structuredClone(store.state.getState().records)
  store.receive(rows(real), [])
  const records = (kind: string) =>
    Object.values(store.state.getState().records[kind] ?? {}) as Record<string, unknown>[]
  return { store, sent, perform, rows, real, records, project }
}

test("練習用の AI のクエスチョンにサブミットでき、クローズリクエストまで届く。常駐へは送らず、捨てると始める前に戻る", async () => {
  const { store, sent, perform, rows, real, records, project } = started()
  await Bun.sleep(1)
  const before = sent.length
  store.startWindowOnly()
  let made: Record<string, unknown> = {}
  const make = (action: string) => {
    const result = perform(action, { tour: PAGE_TOUR.id, made })
    made = { ...made, [action]: result }
    return result
  }
  const ai = make(`${BASE}tour-ai-make`)
  const practice = make("@matomezu/taskboard:tour-practice-project-make")
  const { ticket } = make("@matomezu/taskboard:tour-practice-ticket-make")
  // 本物のプロジェクトには足さず、練習用の AI が書いた 1 枚目になる
  expect(practice.project).not.toBe(project)
  expect(records(TICKET)).toMatchObject([
    {
      project: practice.project,
      number: 1,
      name: "勉強会の準備",
      lane: "unsorted",
      assignees: [],
      createdBy: { kind: "ai", workroom: { id: ai.workroom, name: "練習用の AI" } },
    },
  ])
  const on = { record: ticket as string }
  perform("@matomezu/taskboard:ticket-update", { assigneesAdd: [ai.workroom] }, on)

  const asked = make("@matomezu/question:tour-question-make")
  const { sheet } = make(`${BASE}tour-answer-sheet-open`)
  const sender = { participant: ai.participant, workroom: ai.workroom }
  expect(records(`${BASE}mail`)).toMatchObject([{ senderKind: "ai", sender, props: { sheet } }])
  // 本物の書庫を読み直しても、続きから進む
  await Bun.sleep(1)
  store.receive(rows(real), [])

  const page = store.state.getState().pages[asked.page as string] as unknown as {
    choices: { options: { id: string }[] }
  }
  const answer = { chosen: [page.choices.options[0]?.id] }
  const onSheet = { record: sheet as string }
  perform(`${BASE}answer-sheet-answer`, { book: asked.book, page: asked.page, answer }, onSheet)
  perform(`${BASE}tour-answer-sheet-submit`, { sheet, book: asked.book })
  expect(records(`${BASE}answer-sheet`)).toEqual([])
  expect(records(`${BASE}answer-receipt`)).toMatchObject([{ id: sheet, answers: { [asked.page as string]: answer } }])

  make(`${BASE}tour-close-request-open`)
  expect(records(`${BASE}close-request`)).toMatchObject([
    { workroom: ai.workroom, work: { subject: TICKET, id: ticket }, state: "asking" },
  ])
  expect(records(`${BASE}mail`)).toHaveLength(2)
  perform("@matomezu/taskboard:ticket-complete", {}, on)
  expect(records(`${BASE}close-request`)).toMatchObject([{ state: "closed" }])

  await Bun.sleep(1)
  expect(sent).toHaveLength(before)
  store.dropWindowOnly()
  expect(store.state.getState().records).toEqual(real)
})

test("前に作る物が無ければ、練習用のチケット・クエスチョン・アンサーシート・クローズリクエストは断る", () => {
  const { store } = started()
  store.startWindowOnly()
  for (const action of [
    "@matomezu/taskboard:tour-practice-ticket-make",
    "@matomezu/question:tour-question-make",
    `${BASE}tour-answer-sheet-open`,
    `${BASE}tour-close-request-open`,
  ])
    expect(store.actions.performById(action, { tour: PAGE_TOUR.id }, undefined as never)).toMatchObject({ ok: false })
})
