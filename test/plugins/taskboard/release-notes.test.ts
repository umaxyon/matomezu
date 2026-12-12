// リリースノート（タスクボード）: ticket-complete で完了したチケットは、リリースノートの未記入（releaseNote pending）になり、
// 完了のレーンから出すと外れる。完了のレーンを付け替えて完了になったチケットは載らない
import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import type { Annotation } from "../../../web/src/core/annotation"
import { archiveScope } from "../../../web/src/core/archive"
import {
  type ImportHere,
  importable,
  importPreview,
  importWrites,
  type StagedArchive,
} from "../../../web/src/core/archive-import"
import { backyardIdOf } from "../../../web/src/core/folders"
import { translate } from "../../../web/src/core/i18n/i18n"
import { type PerformedIn, performIn, type World } from "../../../web/src/core/perform-world"
import { recordAnnotationsIn } from "../../../web/src/core/record-annotation"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import { REMOVED, withCounters, withRecords } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { aiDrawnOfPage, joinedBriefingIn, NO_AI_DRAWN } from "../../../web/src/plugins/base"
import { RELEASE_NOTES } from "../../../web/src/plugins/page-types/release-notes"
import { localDateOf, localTimeOf } from "../../../web/src/plugins/page-types/release-notes/lines"
import { PROJECT, type Project } from "../../../web/src/plugins/taskboard/project"
import { FOLLOW_PROJECT_INFO } from "../../../web/src/plugins/taskboard/release-notes"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket/ticket"
import { HISTORY } from "../../../web/src/plugins/taskboard/ticket-history"
import { CORE_CATALOG, libraryWith } from "../../support"

const A = (id: string) => `@matomezu/taskboard:${id}`
type Done = PerformedIn & {
  result?: Record<string, unknown>
  hostMessages?: readonly { workroom: string; text: string }[]
}

// 書いた物（行・レコード）を状態に重ねる
const withRows = <T>(rows: Record<string, T>, changes: Record<string, unknown> | undefined) => {
  const next = { ...rows }
  for (const [id, row] of Object.entries(changes ?? {})) {
    if (row === REMOVED) delete next[id]
    else next[id] = row as T
  }
  return next
}

export function board() {
  const library = libraryWith([])
  const yard = backyardIdOf(A("project-info"))
  let w: World = {
    pages: library.pages,
    folders: {
      ...library.folders,
      [yard]: { folderRole: "backyard", id: yard, backyard: A("project-info"), lineup: [] },
    },
    settings: {},
    annotations: {},
    records: {},
    counters: {},
  }
  // レコードのアノテーション（種類 → id → 並び）
  let notes: Record<string, Record<string, readonly Annotation[]>> = {}
  let n = 0
  const act = (actor: Actor, action: string, args: unknown, on?: { record: string; subject?: string }) => {
    w = { ...w, recordAnnotations: recordAnnotationsIn(notes) }
    const done = performIn(w, action.includes(":") ? action : A(action), args, on, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => `n${++n}`,
      now: "2026-12-03T00:00:00.000Z",
      today: "2026-12-03",
      actor,
    }) as Done
    if (done.ok)
      w = {
        ...w,
        pages: withRows(w.pages, done.changes?.pages as Record<string, unknown> | undefined),
        folders: withRows(w.folders, done.changes?.folders as Record<string, unknown> | undefined),
        ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
        counters: withCounters(w.counters, done.counters),
      }
    if (done.ok)
      for (const r of done.recordAnnotations ?? [])
        notes = { ...notes, [r.subject]: { ...notes[r.subject], [r.id]: r.annotations } }
    return done
  }
  const user = (action: string, args: unknown, on?: { record: string }) => act(USER, action, args, on)
  user("project-add", {})
  const project = () => Object.values(w.records[PROJECT.id] ?? {})[0] as Project
  const ticket = (args: Record<string, unknown> = {}) =>
    user("ticket-add", { project: project().id, name: "t", lane: "unsorted", ...args }).result?.ticket as string
  const record = (id: string) =>
    w.records[TICKET.id]?.[id] as { releaseNote?: unknown; completedAt?: string; lane: string }
  const laneNamed = (name: string) =>
    (project().lanes.find(l => l.kind === "lane" && l.name === name) as { id: string } | undefined)?.id as string
  const room = (name: string) => user("@matomezu/base:workroom-add", { name, bird: "inko" }).result?.workroom as string
  const notesOf = (subject: string, id: string) => notes[subject]?.[id] ?? []
  return { act, user, room, ticket, project, record, laneNamed, notesOf, world: () => w }
}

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

const ai = (workroom: string): Actor => ({ kind: "ai", workroom: { id: workroom } })
const ADMIN_SET = "@matomezu/base:admin-set"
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

// release-note-write に渡す、記入済みの行
const written = (text: string) => ({ state: "written", text })

// チケットを 1 つ ticket-complete で完了にした板（管理者のワークルーム admin と、ほかのワークルーム other）
function completed() {
  const b = board()
  const admin = b.room("admin")
  const other = b.room("other")
  expect(b.user(ADMIN_SET, { workroom: admin }).ok).toBe(true)
  const t = b.ticket()
  const done = b.user("ticket-complete", {}, { record: t })
  return { ...b, admin, other, t, done }
}

test("完了で未記入になると、管理者のワークルームに 1 通だけ知らせる", () => {
  const b = completed()
  const texts = (b.done.hostMessages ?? []).map(m => [m.workroom, m.text])
  expect(texts).toEqual([[b.admin, expect.stringContaining("its line of the release notes is not written yet")]])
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
test("プロジェクトのアーカイブの範囲は、project-remove で消えるレコード・ページ・フォルダと同じ", () => {
  const b = completed()
  const id = b.project().id
  expect(b.user("story-add", { project: id, name: "s" }).ok).toBe(true)
  expect(b.user("ticket-body-updated", { ticket: b.t }).ok).toBe(true)
  expect(b.act(ai(b.admin), "release-note-write", { ticket: b.t, releaseNote: written("できた") }).ok).toBe(true)
  expect(b.user("project-close", {}, { record: id }).ok).toBe(true)
  const before = b.world()
  const scope = archiveScope(CORE_CATALOG, sourceOf(before.records), before, { subject: PROJECT.id, id })
  if ("wrongShape" in scope) throw new Error(scope.wrongShape)
  const removed = b.user("project-remove", {}, { record: id })
  expect(removed.ok).toBe(true)
  const after = b.world()
  const gone = <T>(was: Record<string, T>, now: Record<string, T>) =>
    Object.keys(was)
      .filter(k => !(k in now))
      .sort()
  const goneRecords = Object.entries(before.records)
    .flatMap(([subject, rows]) => gone(rows, after.records[subject] ?? {}).map(r => `${subject} ${r}`))
    .sort()
  expect(scope.records.map(r => `${r.subject} ${r.id}`).sort()).toEqual(goneRecords)
  expect([...scope.pages].sort()).toEqual(gone(before.pages, after.pages))
  expect([...scope.folders].sort()).toEqual(gone(before.folders, after.folders))
  expect(scope.books.length).toBeGreaterThan(0)
})

// インポートの下見（core/archive-import.ts）: アーカイブの範囲で組んだアーカイブは、消した後の書庫にも、在るままの書庫（入れ替え）にも入れられる。
// プレフィクスのぶつかりは直せば消え、範囲の外の物・入っていないプラグインの物・今の物と重なる id は入れない
test("インポートの下見は、入れ替え・プレフィクスのぶつかり・範囲の外の物・入っていないプラグイン・重なる id を見分ける", () => {
  const b = completed()
  const id = b.project().id
  const { prefix, storyPrefix } = b.project()
  expect(b.user("story-add", { project: id, name: "s" }).ok).toBe(true)
  expect(b.act(ai(b.admin), "release-note-write", { ticket: b.t, releaseNote: written("できた") }).ok).toBe(true)
  const before = b.world()
  const scope = archiveScope(CORE_CATALOG, sourceOf(before.records), before, { subject: PROJECT.id, id })
  if ("wrongShape" in scope) throw new Error(scope.wrongShape)
  const staged: StagedArchive = {
    root: { subject: PROJECT.id, id },
    records: scope.records.map(r => ({ ...r, body: before.records[r.subject]?.[r.id] })),
    books: scope.books,
    pages: scope.pages.map(p => ({ id: p, body: before.pages[p] })),
    folders: scope.folders.map(f => ({ id: f, body: before.folders[f] })),
    counters: Object.entries(before.counters ?? {}).flatMap(([subject, scopes]) =>
      Object.entries(scopes).flatMap(([s, next]) => (s === id ? [{ subject, scope: s, next }] : [])),
    ),
    assets: [],
  }
  const hereOf = (w: ReturnType<typeof b.world>): ImportHere => ({
    source: sourceOf(w.records),
    library: w,
    hasEntry: e => e in w.pages || e in w.folders,
  })
  const preview = (w: ReturnType<typeof b.world>, s: StagedArchive = staged, edits = {}) =>
    importPreview(CORE_CATALOG, hereOf(w), s, edits)
  const replaced = preview(before)
  expect([replaced.replaces, replaced.collisions, replaced.misfits, importable(replaced)]).toEqual([true, 0, [], true])
  expect(replaced.nowCounts).toEqual(replaced.counts)
  expect(b.user("project-close", {}, { record: id }).ok).toBe(true)
  expect(b.user("project-remove", {}, { record: id }).ok).toBe(true)
  const after = b.world()
  const fresh = preview(after)
  expect([fresh.replaces, fresh.collisions, fresh.misfits, fresh.missingPlugins]).toEqual([false, 0, [], []])
  expect(fresh.counts[TICKET.id]).toBe(1)
  // 同じプレフィクスのプロジェクトが在れば、ぶつかる（直せば消える）
  expect(b.user("project-add", { prefix, storyPrefix: "Z" }).ok).toBe(true)
  expect(preview(b.world()).conflicts).toEqual(["prefix"])
  expect(preview(b.world(), staged, { prefix: "QQ-" }).conflicts).toEqual([])
  // 範囲の外のレコードと、入っていないプラグインの物
  const extra = (r: StagedArchive["records"][number]) => preview(after, { ...staged, records: [...staged.records, r] })
  const other = { ...(before.records[TICKET.id]?.[b.t] as object), id: "x", project: "elsewhere" }
  expect(extra({ subject: TICKET.id, id: "x", body: other }).misfits).toEqual([{ kind: "scope", count: 1 }])
  expect(extra({ subject: "@ex/gone:thing", id: "y", body: { id: "y" } }).missingPlugins).toEqual(["@ex/gone"])
  expect(staged.counters.length).toBeGreaterThan(0)
  const counter = { subject: TICKET.id, scope: "elsewhere", next: 1 }
  expect(preview(after, { ...staged, counters: [counter] }).misfits).toEqual([{ kind: "counter", count: 1 }])
  // 今の物と重なるページの id
  const page = staged.pages[0]?.id as string
  const clash = preview({
    ...after,
    pages: { ...after.pages, [page]: before.pages[page] as (typeof after.pages)[string] },
  })
  expect(clash.collisions).toBe(1)
  expect(storyPrefix).not.toBe("")
})

test("インポートで書く物は、今との差で入れ替え、ここに無いワークルームの担当を外し、入れ替えの在る無しが違えば断る", () => {
  const b = completed()
  const id = b.project().id
  const open = b.ticket()
  const before = b.world()
  const scope = archiveScope(CORE_CATALOG, sourceOf(before.records), before, { subject: PROJECT.id, id })
  if ("wrongShape" in scope) throw new Error(scope.wrongShape)
  const bodyOf = (subject: string, rid: string) => {
    const body = before.records[subject]?.[rid]
    // 担当: ここに在るワークルームと、ここに無いワークルーム
    return subject === TICKET.id && rid === open ? { ...(body as object), assignees: [b.admin, "gone-room"] } : body
  }
  const staged: StagedArchive = {
    root: { subject: PROJECT.id, id },
    records: scope.records.map(r => ({ ...r, body: bodyOf(r.subject, r.id) })),
    books: scope.books,
    pages: scope.pages.map(p => ({ id: p, body: before.pages[p] })),
    folders: scope.folders.map(f => ({ id: f, body: before.folders[f] })),
    counters: [],
    assets: [],
  }
  const added = b.ticket()
  const w = b.world()
  const here: ImportHere = { source: sourceOf(w.records), library: w, hasEntry: e => e in w.pages || e in w.folders }
  expect(importWrites(CORE_CATALOG, here, staged, {}, false)).toBe("not-importable")
  const out = importWrites(CORE_CATALOG, here, staged, {}, true)
  if (out === "not-importable") throw new Error("not importable")
  const change = (rid: string) => out.records.find(c => c.subject === TICKET.id && c.id === rid)?.record
  expect(change(added)).toBe(REMOVED)
  expect((change(open) as { assignees: string[] }).assignees).toEqual([b.admin])
  expect(change(b.t)).toEqual(before.records[TICKET.id]?.[b.t])
  // プロジェクト情報のブックは、バックヤードの並びに残る
  const book = scope.books[0]?.book as string
  const backyard = out.folders.find(f => f.id === backyardIdOf(scope.books[0]?.backyard as string))?.row as {
    lineup: { id: string }[]
  }
  expect(backyard.lineup.some(r => r.id === book)).toBe(true)
  expect(out.cleared.records.some(k => k.id === added)).toBe(true)
})
