// リリースノート（タスクボード）: ticket-complete で完了したチケットは、リリースノートの未記入（releaseNote pending）になり、
// 完了のレーンから出すと外れる。完了のレーンを付け替えて完了になったチケットは載らない
import { expect, test } from "bun:test"
import { PAIRED_HOST } from "../../../web/src/core/actor"
import { translate } from "../../../web/src/core/i18n/i18n"
import type { World } from "../../../web/src/core/perform-world"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import { aiDrawnOfPage, joinedBriefingIn, NO_AI_DRAWN } from "../../../web/src/plugins/base"
import { RELEASE_NOTES } from "../../../web/src/plugins/page-types/release-notes"
import { localDateOf, localTimeOf } from "../../../web/src/plugins/page-types/release-notes/lines"
import { PROJECT } from "../../../web/src/plugins/taskboard/project"
import { FOLLOW_PROJECT_INFO, KEPT_RELEASE_NOTE } from "../../../web/src/plugins/taskboard/release-notes"
import { NOTES_READS, releaseNoteLinesOf } from "../../../web/src/plugins/taskboard/release-notes/notes"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket/ticket"
import { HISTORY } from "../../../web/src/plugins/taskboard/ticket-history"
import { CORE_CATALOG } from "../../support"
import { A, ai, board, completed, written } from "./board-world"

// プロジェクト情報のバックヤードに在るブック（id → 名前と、見えるページのタイプ。隠しページで生まれる用語集は数えない）
const projectInfoBooks = (w: World) => {
  const yard = Object.values(w.folders).find(
    f => f.folderRole === "backyard" && (f as { backyard?: string }).backyard === A("project-info"),
  )
  return (yard?.lineup ?? []).map(r => {
    const book = w.folders[r.id] as { title: string; lineup: readonly { id: string }[] } | undefined
    return {
      id: r.id,
      title: book?.title,
      types: (book?.lineup ?? []).flatMap(p => {
        const page = w.pages[p.id] as { type?: string; hidden?: boolean } | undefined
        return page?.hidden ? [] : [page?.type]
      }),
    }
  })
}

// ワークルームのノートのページのタイプ（プロジェクトの管理者ノートを、プロジェクト情報のブックにいつも置く）
const NOTE = "@matomezu/workroom-note:workroom-note"
// プロジェクトを作ったときに出来る、プロジェクトの管理者ノートだけのブック
const noteOnly = (b: ReturnType<typeof completed>) => [
  { id: expect.any(String), title: b.project().name, types: [NOTE] },
]

test("リリースノートの状態と閉じた時点（completedAt）は、チケットが完了のレーンにある間だけ持つ: ticket-complete で付き（未記入）、完了のレーンにいる間の直しでは残り、出すと外れる", () => {
  const b = board()
  const t = b.ticket()
  const steps: [string, () => unknown][] = [
    ["作った", () => {}],
    ["レーンを変えた", () => b.user("ticket-update", { lane: b.laneNamed("未着手") }, { record: t })],
    [
      "完了のレーンに入れようとした（断る）",
      () => b.user("ticket-update", { lane: b.project().doneLane }, { record: t }),
    ],
    ["完了した", () => b.user("ticket-complete", {}, { record: t })],
    ["完了のレーンで直した", () => b.user("ticket-update", { name: "z" }, { record: t })],
    ["完了のレーンから出した", () => b.user("ticket-update", { lane: b.laneNamed("未着手") }, { record: t })],
    ["また完了した", () => b.user("ticket-complete", {}, { record: t })],
  ]
  const seen = steps.map(([name, step]) => {
    step()
    const r = b.record(t)
    return { name, done: r.lane === b.project().doneLane, completed: r.completedAt !== undefined, note: r.releaseNote }
  })
  const pending = { state: "pending" }
  expect(seen).toEqual([
    { name: "作った", done: false, completed: false, note: undefined },
    { name: "レーンを変えた", done: false, completed: false, note: undefined },
    { name: "完了のレーンに入れようとした（断る）", done: false, completed: false, note: undefined },
    { name: "完了した", done: true, completed: true, note: pending },
    { name: "完了のレーンで直した", done: true, completed: true, note: pending },
    { name: "完了のレーンから出した", done: false, completed: false, note: undefined },
    { name: "また完了した", done: true, completed: true, note: pending },
  ])
  const keys = CORE_CATALOG.subjects.get(TICKET.id)?.keys
  expect(keys?.releaseNote?.of(b.record(t) as never)).toBe("pending")
  expect(keys?.completedAt?.of(b.record(t) as never)).toBe(b.record(t).completedAt)
})

test("完了で未記入になると、管理者のワークルームに 1 通だけ知らせる", () => {
  const b = completed()
  const texts = (b.done.hostMessages ?? []).map(m => [m.workroom, m.text])
  expect(texts).toEqual([[b.admin, expect.stringContaining("its line of the release notes is not written yet")]])
  // 管理者が決めることと、使うアクション・記入不要の道も書く
  for (const part of ["As the administrator", A("release-note-write"), "written", "skipped"])
    expect(texts[0]?.[1]).toContain(part)
  // 未記入のままの直しでは、知らせない
  const edited = b.user("ticket-update", { name: "z" }, { record: b.t })
  expect(edited.hostMessages ?? []).toEqual([])
})

test("release-note-write は、最初の 1 行でプロジェクト情報のブックにリリースノートのページを作り、次からは同じブックに書く。空の文は断り、未記入に戻せる", () => {
  const b = completed()
  const made = projectInfoBooks(b.world())[0]?.id as string
  const first = b.act(ai(b.admin), "release-note-write", { ticket: b.t, releaseNote: written("できるようになった") })
  expect(first.ok).toBe(true)
  expect(b.record(b.t).releaseNote).toEqual({ state: "written", text: "できるようになった" })
  const books = projectInfoBooks(b.world())
  expect(first.result?.book).toBe(made)
  expect(books).toEqual([{ id: made, title: b.project().name, types: [NOTE, RELEASE_NOTES.id] }])
  const t2 = b.ticket()
  expect(b.user("ticket-complete", {}, { record: t2 }).ok).toBe(true)
  const second = b.user("release-note-write", { ticket: t2, releaseNote: written("もう 1 つ") })
  expect(second.result?.book).toBe(first.result?.book)
  expect(projectInfoBooks(b.world())).toEqual(books)
  expect(b.user("release-note-write", { ticket: t2, releaseNote: written("  ") })).toMatchObject({ ok: false })
  expect(b.user("release-note-write", { ticket: t2, releaseNote: { state: "pending" } }).ok).toBe(true)
  expect(b.record(t2).releaseNote).toEqual({ state: "pending" })
})

test("記入不要にすると、索引キー releaseNote は skipped になり、リリースノートのページを作らず、リリースノートの行に出ない。どの状態からどの状態へも移せる", () => {
  const b = completed()
  const skipped = b.user("release-note-write", { ticket: b.t, releaseNote: { state: "skipped" } })
  expect(skipped.ok).toBe(true)
  expect(skipped.result).toEqual({})
  expect(b.record(b.t).releaseNote).toEqual({ state: "skipped" })
  const key = CORE_CATALOG.subjects.get(TICKET.id)?.keys?.releaseNote
  expect(key?.of(b.record(b.t) as never)).toBe("skipped")
  expect(projectInfoBooks(b.world())).toEqual(noteOnly(b))
  // 未記入に戻しても、リリースノートのページを作らない
  expect(b.user("release-note-write", { ticket: b.t, releaseNote: { state: "pending" } }).ok).toBe(true)
  expect(b.record(b.t).releaseNote).toEqual({ state: "pending" })
  expect(projectInfoBooks(b.world())).toEqual(noteOnly(b))
  // 記入済みから記入不要にすると、行が消える（ブックは残る）
  const book = b.user("release-note-write", { ticket: b.t, releaseNote: written("x") }).result?.book as string
  expect(b.user("release-note-write", { ticket: b.t, releaseNote: { state: "skipped" } }).ok).toBe(true)
  const w = b.world()
  const drawn = aiDrawnOfPage(
    CORE_CATALOG,
    sourceOf(w.records),
    w.folders,
    book,
    { id: "p", type: RELEASE_NOTES.id },
    new Date(),
  )
  if (drawn === NO_AI_DRAWN) throw new Error("no drawn")
  expect(drawn.all).toEqual([])
  expect(b.user("release-note-write", { ticket: b.t, releaseNote: written("y") }).ok).toBe(true)
  expect(b.record(b.t).releaseNote).toEqual({ state: "written", text: "y" })
})

test("release-note-write は、ticket-complete で完了していないチケットを断る", () => {
  const b = completed()
  const t = b.ticket()
  expect(b.user("release-note-write", { ticket: t, releaseNote: written("x") })).toMatchObject({ ok: false })
  expect(projectInfoBooks(b.world())).toEqual(noteOnly(b))
})

test("リリースノートを書けるのは利用者と管理者の AI だけ。ほかの AI はチケットの行も（記入不要にする事も）、プロジェクト情報のブックも変えられない", () => {
  const b = completed()
  expect(b.act(ai(b.other), "release-note-write", { ticket: b.t, releaseNote: written("x") })).toMatchObject({
    ok: false,
    reason: "denied",
  })
  expect(b.act(ai(b.other), "release-note-write", { ticket: b.t, releaseNote: { state: "skipped" } })).toMatchObject({
    ok: false,
    reason: "denied",
  })
  expect(b.record(b.t).releaseNote).toEqual({ state: "pending" })
  expect(b.act(ai(b.admin), "release-note-write", { ticket: b.t, releaseNote: written("x") }).ok).toBe(true)
  const book = projectInfoBooks(b.world())[0]?.id as string
  expect(b.act(ai(b.other), "@matomezu/base:entry-rename", { entry: book, title: "y" })).toMatchObject({
    ok: false,
    reason: "denied",
    permission: A("release-note-writers"),
  })
  // 管理者の AI が行の文を直すのは通る
  expect(b.act(ai(b.admin), "release-note-write", { ticket: b.t, releaseNote: written("x2") }).ok).toBe(true)
})

test("管理者が決まっていないとき、ワークルームの無い者はリリースノートを書けない（利用者は書ける）", () => {
  // PAIRED_HOST はワークルームの無いアクター
  const b = board()
  const t = b.ticket()
  expect(b.user("ticket-complete", {}, { record: t }).ok).toBe(true)
  expect(b.act(PAIRED_HOST, "release-note-write", { ticket: t, releaseNote: written("x") })).toMatchObject({
    ok: false,
    reason: "denied",
  })
  expect(b.record(t).releaseNote).toEqual({ state: "pending" })
  expect(b.user("release-note-write", { ticket: t, releaseNote: written("x") }).ok).toBe(true)
})

test("プロジェクトを作るとプロジェクト情報のブックをプロジェクトの管理者ノートを入れて作り、名前を変えるとブックの名前が変わり、プロジェクトが消えてもフォローステップは何もしない（ブックは core が消す）", () => {
  const b = completed()
  expect(b.user("release-note-write", { ticket: b.t, releaseNote: written("x") }).ok).toBe(true)
  expect(b.user("project-update", { name: "新しい名前" }, { record: b.project().id }).ok).toBe(true)
  expect(projectInfoBooks(b.world()).map(x => x.title)).toEqual(["新しい名前"])
  const id = b.project().id
  expect(FOLLOW_PROJECT_INFO.follow({ id, before: b.project(), after: "removed" } as never, {} as never)).toEqual({})
})

test("リリースノートのページは、利用者も消せない", () => {
  const b = completed()
  const book = b.user("release-note-write", { ticket: b.t, releaseNote: written("x") }).result?.book as string
  const w = b.world()
  const page = (w.folders[book] as { lineup: readonly { id: string }[] }).lineup
    .map(r => r.id)
    .find(id => (w.pages[id] as { type?: string } | undefined)?.type === RELEASE_NOTES.id) as string
  expect(b.user("@matomezu/base:page-remove", { page }, { book } as never)).toMatchObject({
    ok: false,
    permission: "@matomezu/base:page-stays",
  })
  expect(projectInfoBooks(b.world())[0]?.types).toEqual([NOTE, RELEASE_NOTES.id])
})

test("AI に見せるリリースノートのページは、ビューと同じ日ごとの行を drawn に置き、目次は日と月ごとの数、item は月でその月の日、日付でその日、行の id でその行", () => {
  const b = completed()
  const done = b.user("release-note-write", { ticket: b.t, releaseNote: written("できるようになった") })
  const book = done.result?.book as string
  const w = b.world()
  const page = { id: "p", type: RELEASE_NOTES.id }
  const drawn = aiDrawnOfPage(CORE_CATALOG, sourceOf(w.records), w.folders, book, page, new Date())
  if (drawn === NO_AI_DRAWN) throw new Error("no drawn")
  const date = localDateOf("2026-12-03T00:00:00.000Z")
  const id = `${b.t}:release-note`
  const line = {
    id,
    time: localTimeOf("2026-12-03T00:00:00.000Z"),
    label: expect.any(String),
    text: "できるようになった",
  }
  expect(drawn.all).toEqual([{ date, lines: [line], groups: [] }])
  expect(drawn.outline).toEqual({ days: [{ date, count: 1 }], months: [{ month: date.slice(0, 7), count: 1 }] })
  expect(drawn.items.get(date.slice(0, 7))).toEqual([{ date, count: 1 }])
  expect(drawn.items.get(id)).toEqual({ date, ...line })
  expect(drawn.items.get(date)).toEqual({ date, lines: [line], groups: [] })
  // バックヤードに無いブックのページは答えない
  expect(aiDrawnOfPage(CORE_CATALOG, sourceOf(w.records), w.folders, "nowhere", page, new Date())).toBe(NO_AI_DRAWN)
})

test("リリースノートの行に付けた伝言は、行が在る間（文を書いた間）だけ付き、行が消えると外れる", () => {
  const b = completed()
  // 送り先の居る事（参加中の AI が要る）
  const who = b.user("@matomezu/base:participant-request", {
    ai: "claude",
    model: "opus",
    env: "wsl",
    sessionName: "a",
    link: "l",
  }).result?.participant as string
  expect(b.user("@matomezu/base:participant-accept", { workroom: b.admin }, { record: who }).ok).toBe(true)
  const line = `${b.t}:release-note`
  const on = { record: b.t, subject: TICKET.id }
  const add = (anchor: string) =>
    b.user("@matomezu/base:note-add", { workroom: b.admin, anchors: [anchor], text: "x", removeOnRead: false }, on).ok
  expect(add(line)).toBe(false)
  expect(b.user("release-note-write", { ticket: b.t, releaseNote: written("できる") }).ok).toBe(true)
  expect(add(line)).toBe(true)
  expect(add(b.t)).toBe(true)
  const anchors = () => b.notesOf(TICKET.id, b.t).map(a => a.anchors)
  expect(anchors()).toEqual([[line], [b.t]])
  // 書き直しでは残り、載せないにすると行の物だけ外れる
  expect(b.user("release-note-write", { ticket: b.t, releaseNote: written("できた") }).ok).toBe(true)
  expect(anchors()).toEqual([[line], [b.t]])
  expect(b.user("release-note-write", { ticket: b.t, releaseNote: { state: "skipped" } }).ok).toBe(true)
  expect(anchors()).toEqual([[b.t]])
})

// 参加した AI に添える、そのワークルームが片付けたチケット（チケット履歴の aiJoinedWorkroom）
test("担当から外れて完了したチケットを、新しい順に 5 件まで、リリースノートの行を添えて言う。ほかのワークルームの物は言わない", () => {
  const b = board()
  const mine = b.room("mine")
  const other = b.room("other")
  const tickets = Array.from({ length: 6 }, (_, i) => b.ticket({ name: `t${i}`, assignees: [mine] }))
  const theirs = b.ticket({ name: "theirs", assignees: [other] })
  for (const t of [...tickets, theirs]) expect(b.user("ticket-complete", {}, { record: t }).ok).toBe(true)
  expect(
    b.user("release-note-write", { ticket: tickets[5], releaseNote: { state: "written", text: "できた" } }).ok,
  ).toBe(true)
  const w = b.world()
  const say = (room: string) =>
    HISTORY.aiJoinedWorkroom?.(room, readerOf(CORE_CATALOG, sourceOf(w.records), HISTORY.aiJoinedWorkroomReads ?? []))
  const text = say(mine) ?? ""
  expect(text).toContain("Tickets your workroom completed lately")
  const lines = text.split("\n").slice(1)
  expect(lines).toHaveLength(5)
  expect(text).not.toContain('"theirs"')
  expect(text).toContain('"t5" (2026-12-03): できた')
  expect(say("nobody")).toBeUndefined()
})

test("参加の文の字数が足りなければ、片付けたチケットの一覧は、対象の名前（文言の鍵でなく英語の訳）と字数だけにする", () => {
  const b = board()
  const mine = b.room("mine")
  const t = b.ticket({ name: "t0", assignees: [mine] })
  expect(b.user("ticket-complete", {}, { record: t }).ok).toBe(true)
  const w = b.world()
  const brief = (budget: number) =>
    joinedBriefingIn(
      CORE_CATALOG,
      {
        source: sourceOf(w.records),
        folders: w.folders,
        bookOf: () => undefined,
        setting: () => undefined,
        now: new Date(),
      },
      mine,
      false,
      budget,
    )
  expect(brief(10_000)).toContain('"t0"')
  const short = brief(0)
  const title = translate(CORE_CATALOG.messages, "en", HISTORY.title)
  expect(title).not.toBe(HISTORY.title)
  expect(short).toContain(`(What ${title} tells: `)
  expect(short).not.toContain(HISTORY.title)
  expect(short).not.toContain('"t0"')
})

test("閉じたプロジェクトを消すと、同じ書き込みでチケット・ストーリー・チケット履歴とプロジェクト情報のブックも消える。開いているプロジェクトは消せず、AI には断る", () => {
  const b = completed()
  const id = b.project().id
  expect(b.user("story-add", { project: id, name: "s" }).ok).toBe(true)
  expect(b.user("ticket-body-updated", { ticket: b.t }).ok).toBe(true)
  expect(projectInfoBooks(b.world())).toHaveLength(1)
  expect(b.user("project-remove", {}, { record: id })).toMatchObject({ ok: false, reason: "refused" })
  expect(b.user("project-close", {}, { record: id }).ok).toBe(true)
  expect(b.act(ai(b.admin), "project-remove", {}, { record: id }).ok).toBe(false)
  const removed = b.user("project-remove", {}, { record: id })
  expect(removed.ok).toBe(true)
  const w = b.world()
  const left = (kind: string) => Object.keys(w.records[kind] ?? {})
  expect([left(PROJECT.id), left(TICKET.id), left(A("story")), left(HISTORY.id)]).toEqual([[], [], [], []])
  expect(projectInfoBooks(w)).toEqual([])
})

// アーカイブの範囲（core/archive.ts）は、プロジェクトを完全に消す書き込みで一緒に消える物と同じ（プロジェクトのエクスポートが書き出す物）

// プロジェクトのリリースノートの行（ビューと AI が並べる物）
const linesOf = (b: ReturnType<typeof board>) =>
  releaseNoteLinesOf(
    { subject: PROJECT.id, id: b.project().id },
    readerOf(CORE_CATALOG, sourceOf(b.world().records), NOTES_READS),
  )
const keptOf = (b: ReturnType<typeof board>) => Object.values(b.world().records[KEPT_RELEASE_NOTE.id] ?? {})

test("完了のチケットを消すとき、記入済みの行は releaseNoteLine keep で残した行になってリリースノートに残り、remove で一緒に消える。記入済みなのに指定が無ければ断る", () => {
  const b = completed()
  const story = b.user("story-add", { project: b.project().id, name: "s" }).result?.story as string
  expect(b.user("ticket-update", { story }, { record: b.t }).ok).toBe(true)
  b.user("release-note-write", { ticket: b.t, releaseNote: written("できるようになった") })
  const before = linesOf(b)
  expect(b.user("ticket-remove", {}, { record: b.t }).ok).toBe(false)
  expect(b.user("ticket-remove", { releaseNoteLine: "keep" }, { record: b.t }).ok).toBe(true)
  const kept = (keptOf(b) as { id: string }[])[0]?.id as string
  // 番号の見せ方・時点・まとまり・文は、消す前の行と同じ。行の id と開く先は、残した行のレコード
  expect(linesOf(b) as unknown[]).toEqual([
    { ...before[0], id: kept, record: { subject: KEPT_RELEASE_NOTE.id, id: kept } },
  ])
  const t2 = b.ticket()
  b.user("ticket-complete", {}, { record: t2 })
  b.user("release-note-write", { ticket: t2, releaseNote: written("もう 1 つ") })
  expect(b.user("ticket-remove", { releaseNoteLine: "remove" }, { record: t2 }).ok).toBe(true)
  expect(keptOf(b)).toHaveLength(1)
  expect(linesOf(b).map(l => l.text)).toEqual(["できるようになった"])
})

test("記入済みでない（未記入・記入不要）完了のチケットは、指定が無くても消え、残した行を作らない", () => {
  const b = completed()
  expect(b.user("ticket-remove", { releaseNoteLine: "keep" }, { record: b.t }).ok).toBe(true)
  const t2 = b.ticket()
  b.user("ticket-complete", {}, { record: t2 })
  b.user("release-note-write", { ticket: t2, releaseNote: { state: "skipped" } })
  expect(b.user("ticket-remove", {}, { record: t2 }).ok).toBe(true)
  expect(keptOf(b)).toEqual([])
})

test("残した行は、ストーリーが消えるとまとまりが外れ、プロジェクトが消えると一緒に消える", () => {
  const b = completed()
  const story = b.user("story-add", { project: b.project().id, name: "s" }).result?.story as string
  b.user("ticket-update", { story }, { record: b.t })
  b.user("release-note-write", { ticket: b.t, releaseNote: written("できるようになった") })
  b.user("ticket-remove", { releaseNoteLine: "keep" }, { record: b.t })
  expect(linesOf(b)[0]?.group).toMatchObject({ id: story })
  expect(b.user("story-remove", {}, { record: story }).ok).toBe(true)
  expect(linesOf(b)[0]?.group).toBe("none")
  const project = b.project().id
  b.user("project-close", {}, { record: project })
  expect(b.user("project-remove", {}, { record: project }).ok).toBe(true)
  expect(keptOf(b)).toEqual([])
})

test("リリースノートの行は、同じストーリーの行が何本あっても、ストーリーのレコードを 1 度だけ引く", () => {
  const b = completed()
  const story = b.user("story-add", { project: b.project().id, name: "s" }).result?.story as string
  const second = b.ticket()
  b.user("ticket-complete", {}, { record: second })
  for (const t of [b.t, second]) {
    expect(b.user("ticket-update", { story }, { record: t }).ok).toBe(true)
    expect(b.user("release-note-write", { ticket: t, releaseNote: written(`${t} の文`) }).ok).toBe(true)
  }
  const read = readerOf(CORE_CATALOG, sourceOf(b.world().records), NOTES_READS)
  const asked: string[] = []
  const lines = releaseNoteLinesOf(
    { subject: PROJECT.id, id: b.project().id },
    {
      ...read,
      record: (subject, id) => {
        asked.push(id)
        return read.record(subject, id)
      },
    },
  )
  expect(lines.map(l => l.group)).toEqual([
    expect.objectContaining({ id: story }),
    expect.objectContaining({ id: story }),
  ])
  expect(asked.filter(id => id === story)).toHaveLength(1)
})
