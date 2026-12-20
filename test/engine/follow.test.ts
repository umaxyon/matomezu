// ホストのエンジンでのフォローステップ: 応じた変わりが利用者の直している物（編集ロック）に当たれば、利用者のアクションでも断る。
// 通れば、応じて変えたレコードを AI への知らせ（notice）に書く。行った AI のワークルームに宛てた常駐メッセージも notice に書く
import { expect, test } from "bun:test"
import { USER } from "../../web/src/core/actor"
import { performIn, type World } from "../../web/src/core/perform-world"
import { withCounters, withRecords } from "../../web/src/core/records"
import "../../web/src/engine/engine"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { WORKROOM } from "../../web/src/plugins/base/participant/workroom"
import { CURRENT_WORK } from "../../web/src/plugins/taskboard/current-work"
import type { Project } from "../../web/src/plugins/taskboard/project"
import { CORE_CATALOG, unmarked } from "../support"

const engine = globalThis as unknown as { matomezuPerform(input: string): string }
const T = (id: string) => `@matomezu/taskboard:${id}`

// ワークルーム 1 つと、それを担当に持つ作業中でないレーンのチケット 1 枚
function board() {
  let w: World = { pages: {}, folders: {}, settings: {}, annotations: {}, records: {}, counters: {} }
  let n = 0
  const user = (action: string, args: unknown) => {
    const done = performIn(w, action, args, undefined, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "en",
      newId: () => `n${++n}`,
      now: "2026-11-22T00:00:00.000Z",
      today: "2026-11-22",
      actor: USER,
    })
    if (!done.ok) throw new Error(JSON.stringify(done))
    w = { ...w, records: withRecords(w.records, done.records ?? []), counters: withCounters(w.counters, done.counters) }
    return done.result as Record<string, string>
  }
  const room = user("@matomezu/base:workroom-add", { name: "a", bird: "@matomezu/base:bird-kind-inko" })
    .workroom as string
  user(T("project-add"), { name: "P" })
  const project = Object.values(w.records[T("project")] ?? {})[0] as Project
  const lane = (working: boolean) =>
    project.lanes.flatMap(l =>
      l.kind === "lane" && (l.id === project.workingLane) === working && l.id !== project.doneLane ? [l.id] : [],
    )[0] as string
  const ticket = user(T("ticket-add"), { project: project.id, name: "t", lane: lane(false), assignees: [room] })
    .ticket as string
  return { room, ticket, doing: lane(true), records: w.records }
}

// 利用者がチケットを作業中のレーンへ移す（ワークルームのカレントワークを、フォローステップがこのチケットにする）
// watched なら、利用者がそのワークルームのカレントワークを直している
const move = (watched = false, byAi = false) => {
  const { room, ticket, doing, records } = board()
  const out = JSON.parse(
    engine.matomezuPerform(
      JSON.stringify({
        actions: [
          {
            action: T("ticket-update"),
            args: { lane: doing },
            on: { record: ticket },
            now: "2026-11-22T01:00:00.000Z",
          },
        ],
        settings: {},
        records,
        ...(watched ? { watchedRecords: { [CURRENT_WORK.id]: [room] } } : {}),
        ...(byAi ? { actor: { kind: "ai", workroom: room } } : {}),
      }),
    ),
  )
  return { out, room, ticket }
}

test("応じて変えたレコードは、利用者のアクションでも、直している物なら being-edited で断る", () => {
  expect(move(true).out).toEqual({ ok: false, reason: "being-edited", at: 0 })
})

test("通れば、応じて変えたレコードが records に載り、notice に書かれる", () => {
  const { out, room, ticket } = move()
  expect(out).toMatchObject({
    ok: true,
  })
  // 移したチケット・ワークルームのカレントワークとワークルームの作業（チケット履歴の移動の行もある）
  expect(out.records).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ subject: T("ticket"), id: ticket }),
      expect.objectContaining({
        subject: CURRENT_WORK.id,
        id: room,
        record: expect.objectContaining({ id: room, ticket }),
      }),
      expect.objectContaining({
        subject: WORKROOM.id,
        id: room,
        record: expect.objectContaining({ work: { subject: T("ticket"), id: ticket } }),
      }),
      expect.objectContaining({ subject: T("ticket-history") }),
    ]),
  )
  expect(unmarked(out.notice ?? "")).toContain(`${CURRENT_WORK.id} ${room}`)
})

test("今の作業が替わった常駐メッセージは、行ったのが AI でも利用者でも、作業の行を続ける印（briefing: work）を付けて常駐に渡し、notice には書かない", () => {
  for (const { out } of [move(false, true), move()]) {
    expect(out.hostMessages).toContainEqual(
      expect.objectContaining({ text: expect.stringContaining("Your current work is now"), briefing: "work" }),
    )
    expect(out.notice ?? "").not.toContain("Your current work is now")
  }
})

// ストーリーを消す（チケットに付けたストーリーを、消えた先の片付けが外す）。watched なら、利用者がそのチケットを直している
const removeStory = (watched: boolean, byAi: boolean) => {
  const { room, ticket, records } = board()
  let n = 0
  const at = (action: string, args: unknown, on?: { record: string }, rs = records) => {
    const done = performIn(
      { pages: {}, folders: {}, settings: {}, annotations: {}, records: rs, counters: {} },
      action,
      args,
      on,
      {
        catalog: CORE_CATALOG,
        controlCenter: BUILTIN_CONTROL_CENTER as never,
        lang: "en",
        newId: () => `s${++n}`,
        now: "2026-11-22T00:00:00.000Z",
        today: "2026-11-22",
        actor: USER,
      },
    )
    if (!done.ok) throw new Error(JSON.stringify(done))
    return withRecords(rs, done.records ?? [])
  }
  const project = Object.keys(records[T("project")] ?? {})[0] as string
  const withStory = at(T("story-add"), { project, name: "s" })
  const story = Object.keys(withStory[T("story")] ?? {})[0] as string
  const all = at(T("ticket-update"), { story }, { record: ticket }, withStory)
  return JSON.parse(
    engine.matomezuPerform(
      JSON.stringify({
        actions: [{ action: T("story-remove"), args: {}, on: { record: story }, now: "2026-11-22T01:00:00.000Z" }],
        settings: {},
        records: all,
        ...(watched ? { watchedRecords: { [T("ticket")]: [ticket] } } : {}),
        ...(byAi ? { actor: { kind: "ai", workroom: room } } : {}),
      }),
    ),
  )
}

test("消えた先の片付けで直すレコードは、アクションが自分で変えた物と同じ: 直していれば AI のアクションだけを断り、知らせには書かない", () => {
  expect(removeStory(true, true)).toEqual({ ok: false, reason: "being-edited", at: 0 })
  const byUser = removeStory(true, false)
  expect(byUser).toMatchObject({ ok: true })
  expect(byUser.records).toEqual(expect.arrayContaining([expect.objectContaining({ subject: T("ticket") })]))
  expect(unmarked(removeStory(false, true).notice ?? "")).not.toContain(T("ticket"))
})
