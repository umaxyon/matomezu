// ツアー用のプロジェクトを作るアクション: ストーリー 3 つ（矢印でつなぐ）とチケット 7 枚を、番号を振って一緒に作る。AI には行えない
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { performIn } from "../../../web/src/core/perform-world"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { inDoneLane, PROJECT, type Project } from "../../../web/src/plugins/taskboard/project"
import { STORY } from "../../../web/src/plugins/taskboard/story"
import { finishable } from "../../../web/src/plugins/taskboard/story/shown"
import type { Story } from "../../../web/src/plugins/taskboard/story/story"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket"
import type { Ticket } from "../../../web/src/plugins/taskboard/ticket/ticket"
import { TICKET_SCREEN } from "../../../web/src/plugins/taskboard/ticket-screen"
import { TASKBOARD_TOUR } from "../../../web/src/plugins/taskboard/tour"
import { TOUR_PROJECT_MAKE, TourProjectSchema } from "../../../web/src/plugins/taskboard/tour/data"
import { CORE_CATALOG, newStore } from "../../support"
import { ai } from "./board-world"

const ARGS = { tour: TASKBOARD_TOUR.id }

test("プロジェクトと、ストーリー 3 つ・チケット 7 枚を一緒に作る（担当は無い）", () => {
  const store = newStore()
  // ほかのプロジェクトが使っているプレフィクスは避ける
  store.actions.perform("@matomezu/taskboard:project-add", { name: "今の物", prefix: "A-" })
  // 窓の中だけの書き込みの間でなければ作れない
  expect(store.actions.perform(TOUR_PROJECT_MAKE.id, ARGS)).toMatchObject({ ok: false })
  store.startWindowOnly()
  const done = store.actions.perform(TOUR_PROJECT_MAKE.id, ARGS)
  if (!done.ok) throw new Error(JSON.stringify(done))
  const made = TourProjectSchema.parse(done.result)
  const { records } = store.state.getState()
  const project = records[PROJECT.id]?.[made.project] as Project
  expect(project).toMatchObject({ name: "ツアーのプロジェクト" })
  expect(project.prefix).not.toBe("A-")
  const stories = (Object.values(records[STORY.id] ?? {}) as Story[]).sort((a, b) => a.number - b.number)
  expect(stories.map(s => [s.number, s.name, s.project])).toEqual([
    [1, "登録画面を作る", project.id],
    [2, "ログイン画面を作る", project.id],
    [3, "設定画面を作る", project.id],
  ])
  expect(stories.map(s => s.links)).toEqual([[stories[1]!.id], [stories[2]!.id], []])
  const tickets = (Object.values(records[TICKET.id] ?? {}) as Ticket[]).sort((a, b) => a.number - b.number)
  expect(tickets.map(t => t.number)).toEqual([1, 2, 3, 4, 5, 6, 7])
  expect(tickets.every(t => t.project === project.id && t.assignees.length === 0)).toBe(true)
  // ストーリーマップのツアーが見せるのは、進めている途中の物と、終了させられる物
  expect([made.finished, made.story]).toEqual([stories[0]!.id, stories[1]!.id])
  const ticketsOf = (story: string) => tickets.filter(t => t.story === story)
  expect(finishable(stories[0]!, ticketsOf(made.finished), project)).toBe(true)
  expect(finishable(stories[1]!, ticketsOf(made.story), project)).toBe(false)
  // チケットのツアーが開くのは、作った、担当を付けられる（済んでいない）チケット
  expect(made.screen).toBe(TICKET_SCREEN.id)
  expect(inDoneLane(project, tickets.find(t => t.id === made.props.ticket)!.lane)).toBe(false)
  // どのレーンにもカードがある
  expect(new Set(tickets.map(t => t.lane)).size).toBe(3)
})

test("AI には行えない", () => {
  const s = newStore().state.getState()
  const world = {
    pages: {},
    folders: {},
    settings: s.settings,
    annotations: {},
    records: s.records,
    counters: s.counters,
  }
  const ctx = {
    catalog: CORE_CATALOG,
    controlCenter: BUILTIN_CONTROL_CENTER as never,
    lang: "ja" as const,
    newId: () => `n${Math.random()}`,
    now: "2026-12-02T00:00:00.000Z",
    today: "2026-12-02",
    inWindowOnly: true,
  }
  const run = (actor: typeof USER | ReturnType<typeof ai>) =>
    performIn(world as never, TOUR_PROJECT_MAKE.id, ARGS, undefined, { ...ctx, actor } as never)
  expect(run(ai("w1"))).toMatchObject({ ok: false })
  expect(run(USER)).toMatchObject({ ok: true })
})
