// 管理者が替わっても渡るノート: 管理者ノートは管理者のブック（管理者の印を workKey にするブック）に、プロジェクトの管理者ノートはプロジェクト情報のブックに、
// バックヤードの持ち主のフォローステップがページを入れて作る。行はページで書き、書けるのは管理者のワークルームの AI と利用者だけ（王冠を付け替えると書ける AI も替わる）
import { expect, test } from "bun:test"
import { type Actor, AI_NOT_JOINED, USER } from "../../../../web/src/core/actor"
import { backyardIdOf } from "../../../../web/src/core/folders"
import { bookOf } from "../../../../web/src/core/folders-books"
import { idInText } from "../../../../web/src/core/id-in-text"
import { type PerformedIn, performIn, type World } from "../../../../web/src/core/perform-world"
import { sourceOf } from "../../../../web/src/core/record-source"
import { REMOVED, withCounters, withRecords } from "../../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { joinedBriefingIn, myWorkdeskIn } from "../../../../web/src/plugins/base"
import { NOTE_LINE, type NoteLine } from "../../../../web/src/plugins/page-types/workroom-note/line"
import { WORKROOM_NOTE } from "../../../../web/src/plugins/page-types/workroom-note/note"
import { CORE_CATALOG, libraryWith } from "../../../support"

const ADMIN_BOOK = "@matomezu/base:admin-book"
const PROJECT_INFO = "@matomezu/taskboard:project-info"
const ai = (room: string): Actor => ({ kind: "ai", workroom: { id: room } })
type Done = PerformedIn & { result?: Record<string, unknown> }

const withRows = <T>(rows: Record<string, T>, changes: Record<string, unknown> | undefined) => {
  const next = { ...rows }
  for (const [id, row] of Object.entries(changes ?? {})) {
    if (row === REMOVED) delete next[id]
    else next[id] = row as T
  }
  return next
}

// 管理者のブックとプロジェクト情報のバックヤードの在る状態で、行って書いた物を重ねていく。ワークルーム a・b と、プロジェクトを 1 つ作っておく
function world() {
  const library = libraryWith([])
  const yards = Object.fromEntries(
    [ADMIN_BOOK, PROJECT_INFO, "@matomezu/base:tickets-history"].map(b => [
      backyardIdOf(b),
      { folderRole: "backyard" as const, id: backyardIdOf(b), backyard: b, lineup: [] },
    ]),
  )
  let w: World = {
    pages: library.pages,
    folders: { ...library.folders, ...yards },
    settings: {},
    annotations: {},
    records: {},
    counters: {},
  }
  let n = 0
  const act = (actor: Actor, action: string, args: unknown, on?: { record?: string; book?: string }) => {
    const done = performIn(w, action, args, on as never, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => `n${++n}`,
      now: "2026-12-06T00:00:00.000Z",
      today: "2026-12-06",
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
    return done
  }
  const room = (name: string) =>
    act(USER, "@matomezu/base:workroom-add", { name, bird: "@matomezu/base:bird-kind-inko" }).result?.workroom as string
  // バックヤード backyard のブック（名前と、ノートのページの区分と id）
  const books = (backyard: string) =>
    ((w.folders[backyardIdOf(backyard)] as { lineup: readonly { id: string }[] }).lineup ?? []).map(r => {
      const book = w.folders[r.id] as { title: string; lineup: readonly { id: string }[] }
      const notes = book.lineup.flatMap(e => {
        const p = w.pages[e.id] as { type?: string; which?: string } | undefined
        return p?.type === WORKROOM_NOTE.id ? [{ which: p.which, page: e.id }] : []
      })
      return { id: r.id, title: book.title, notes }
    })
  const line = (id: string) => w.records[NOTE_LINE.id]?.[id] as NoteLine | undefined
  const a = room("a")
  const b = room("b")
  act(USER, "@matomezu/taskboard:project-add", { name: "P" })
  return { act, books, line, a, b, world: () => w }
}

const setAdmin = (x: ReturnType<typeof world>, workroom: string) =>
  expect(x.act(USER, "@matomezu/base:admin-set", { workroom }, { record: "admin" }).ok).toBe(true)

// 初めて印を付けるときは、印のレコードがまだ無いので on を渡さない
const firstAdmin = (x: ReturnType<typeof world>, workroom: string) =>
  expect(x.act(USER, "@matomezu/base:admin-set", { workroom }).ok).toBe(true)

test("管理者の印を書くと管理者のブックを管理者ノートを入れて作り、付け替えても作り直さない。プロジェクトを作るとプロジェクト情報のブックにプロジェクトの管理者ノートが出来る", () => {
  const x = world()
  expect(x.books(ADMIN_BOOK)).toEqual([])
  firstAdmin(x, x.a)
  const made = x.books(ADMIN_BOOK)
  expect(made).toEqual([
    { id: expect.any(String), title: "Administrator", notes: [{ which: "admin", page: expect.any(String) }] },
  ])
  setAdmin(x, x.b)
  setAdmin(x, "none")
  expect(x.books(ADMIN_BOOK)).toEqual(made)
  expect(x.books(PROJECT_INFO).map(b => b.notes.map(n => n.which))).toEqual([["project-admin"]])
})

test("管理者ノートの行は、管理者の AI と利用者だけが書け、王冠を付け替えると書ける AI も替わる", () => {
  const x = world()
  firstAdmin(x, x.a)
  const page = x.books(ADMIN_BOOK)[0]?.notes[0]?.page as string
  const add = (actor: Actor, text: string) =>
    x.act(actor, "@matomezu/workroom-note:note-line-add", { kind: "admin", text, page })
  const first = add(ai(x.a), "起票はレーンを決めて")
  expect(first.ok).toBe(true)
  const id = first.result?.line as string
  expect(x.line(id)).toEqual({
    id,
    role: "admin",
    page,
    text: "起票はレーンを決めて",
    at: "2026-12-06T00:00:00.000Z",
  })
  expect(add(ai(x.b), "x")).toMatchObject({ ok: false, permission: "@matomezu/workroom-note:note-writers" })
  expect(add(USER, "利用者も書ける").ok).toBe(true)
  setAdmin(x, x.b)
  expect(add(ai(x.a), "x")).toMatchObject({ ok: false, permission: "@matomezu/workroom-note:note-writers" })
  expect(add(ai(x.b), "新しい管理者").ok).toBe(true)
  expect(x.act(ai(x.b), "@matomezu/workroom-note:note-line-update", { line: id, text: "直す" }).ok).toBe(true)
  expect(x.act(ai(x.a), "@matomezu/workroom-note:note-line-remove", { line: id })).toMatchObject({ ok: false })
  expect(x.act(ai(x.b), "@matomezu/workroom-note:note-line-remove", { line: id }).ok).toBe(true)
})

test("プロジェクトの管理者ノートも、管理者の AI と利用者だけがページで書ける。ページが無い・区分の違うページは断る", () => {
  const x = world()
  firstAdmin(x, x.a)
  const page = x.books(PROJECT_INFO)[0]?.notes[0]?.page as string
  const add = (actor: Actor, args: Record<string, unknown>) =>
    x.act(actor, "@matomezu/workroom-note:note-line-add", { kind: "project-admin", text: "t", ...args })
  expect(add(ai(x.a), { page }).ok).toBe(true)
  expect(add(ai(x.b), { page })).toMatchObject({ ok: false })
  expect(add(ai(x.a), {})).toMatchObject({ ok: false, reason: "refused" })
  const admin = x.books(ADMIN_BOOK)[0]?.notes[0]?.page as string
  expect(add(ai(x.a), { page: admin })).toMatchObject({ ok: false, reason: "refused" })
})

test("行は、ワークルームのノートと管理者のノートの間では移さない", () => {
  const x = world()
  firstAdmin(x, x.a)
  const page = x.books(ADMIN_BOOK)[0]?.notes[0]?.page as string
  const own = x.act(ai(x.a), "@matomezu/workroom-note:note-line-add", { kind: "operations", text: "役の決まり" })
  expect(own.ok).toBe(true)
  const moved = x.act(ai(x.a), "@matomezu/workroom-note:note-line-update", { line: own.result?.line, kind: "admin" })
  expect(moved).toMatchObject({ ok: false, reason: "refused" })
  const role = x.act(ai(x.a), "@matomezu/workroom-note:note-line-add", { kind: "admin", text: "x", page })
  const back = x.act(ai(x.a), "@matomezu/workroom-note:note-line-update", {
    line: role.result?.line,
    kind: "operations",
  })
  expect(back).toMatchObject({ ok: false, reason: "refused" })
})

test("管理者のブックには、名乗ったページのほかは利用者も置けず、ほかの AI は名前も変えられない", () => {
  const x = world()
  firstAdmin(x, x.a)
  const book = x.books(ADMIN_BOOK)[0]?.id as string
  const page = x.books(ADMIN_BOOK)[0]?.notes[0]?.page as string
  expect(
    x.act(USER, "@matomezu/base:page-add", { type: "@matomezu/markdown:markdown", title: "メモ" }, { book }),
  ).toMatchObject({ ok: false, permission: "@matomezu/base:admin-book" })
  expect(x.act(ai(x.b), "@matomezu/base:entry-rename", { entry: page, title: "y" })).toMatchObject({
    ok: false,
    permission: "@matomezu/base:admin-book",
  })
  expect(x.act(ai(x.a), "@matomezu/base:entry-rename", { entry: page, title: "役の決まり" }).ok).toBe(true)
})

test("管理者の AI の参加の文には、管理者ノートを中身ごと、プロジェクトの管理者ノートを名前・id・字数で渡す。ほかの AI には渡さない。作業机には管理者のブックを出す", () => {
  const x = world()
  firstAdmin(x, x.a)
  const admin = x.books(ADMIN_BOOK)[0]
  const project = x.books(PROJECT_INFO)[0]
  const note = (kind: string, page: string, text: string) =>
    expect(x.act(ai(x.a), "@matomezu/workroom-note:note-line-add", { kind, text, page }).ok).toBe(true)
  note("admin", admin?.notes[0]?.page as string, "起票はレーンを決めて")
  note("project-admin", project?.notes[0]?.page as string, "このプロジェクトは英語で")
  const w = x.world()
  const brief = (room: string, isAdmin: boolean) =>
    joinedBriefingIn(
      CORE_CATALOG,
      {
        source: sourceOf(w.records),
        folders: w.folders,
        bookOf: id => bookOf({ pages: w.pages, folders: w.folders }, id),
        setting: () => undefined,
        now: new Date("2026-12-06T12:00:00"),
      },
      room,
      isAdmin,
    )
  const text = brief(x.a, true)
  expect(text).toContain("起票はレーンを決めて")
  expect(text).not.toContain("このプロジェクトは英語で")
  expect(text).toContain(`${project?.title} / `)
  expect(text).toContain(idInText(project?.notes[0]?.page as string))
  const other = brief(x.b, false)
  expect(other).not.toContain("起票はレーンを決めて")
  expect(other).not.toContain(idInText(project?.notes[0]?.page as string))
  expect(myWorkdeskIn(CORE_CATALOG, sourceOf(w.records), w.folders, x.a).admin).toBe(admin?.id)
  expect(myWorkdeskIn(CORE_CATALOG, sourceOf(w.records), w.folders, x.b).admin).toBeUndefined()
})

test("利用者が王冠を付け替えると、新しい管理者に管理者のブックの読み方を、前の管理者に外れた事を知らせる。置かないようにすると前だけに知らせる", () => {
  const x = world()
  const sent = (workroom: string) => {
    const done = x.act(USER, "@matomezu/base:admin-set", { workroom }, { record: "admin" }) as Done & {
      hostMessages?: readonly { workroom: string; text: string }[]
    }
    expect(done.ok).toBe(true)
    return (done.hostMessages ?? []).map(m => [m.workroom, m.text.slice(0, 40)])
  }
  firstAdmin(x, x.a)
  expect(sent(x.b)).toEqual([
    [x.b, "The user made your workroom the administ"],
    [x.a, "The user made your workroom no longer th"],
  ])
  expect(sent(x.b)).toEqual([])
  expect(sent("none")).toEqual([[x.b, "The user made your workroom no longer th"]])
  expect(sent(x.a)).toEqual([[x.a, "The user made your workroom the administ"]])
})

test("管理者がいないときは、ワークルームの無い AI も、どのワークルームの AI も、管理者ノートの行も管理者のブックも書けない", () => {
  const x = world()
  firstAdmin(x, x.a)
  setAdmin(x, "none")
  const page = x.books(ADMIN_BOOK)[0]?.notes[0]?.page as string
  const loose = AI_NOT_JOINED
  for (const actor of [loose, ai(x.a)]) {
    expect(x.act(actor, "@matomezu/workroom-note:note-line-add", { kind: "admin", text: "x", page })).toMatchObject({
      ok: false,
    })
    expect(x.act(actor, "@matomezu/base:entry-rename", { entry: page, title: "y" })).toMatchObject({ ok: false })
  }
  expect(x.act(USER, "@matomezu/workroom-note:note-line-add", { kind: "admin", text: "x", page }).ok).toBe(true)
})

test("行は、書けるワークルーム workroom か役 role の、どちらか 1 つだけを持つ", () => {
  const line = { id: "l", page: "p", text: "t", at: "2026-12-06T00:00:00Z" }
  expect(NOTE_LINE.record.safeParse({ ...line, workroom: "a" }).success).toBe(true)
  expect(NOTE_LINE.record.safeParse({ ...line, role: "admin" }).success).toBe(true)
  expect(NOTE_LINE.record.safeParse({ ...line, workroom: "a", role: "admin" }).success).toBe(false)
  expect(NOTE_LINE.record.safeParse(line).success).toBe(false)
})
