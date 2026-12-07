// プロジェクト用語集: プロジェクトを作るとプロジェクト情報のブックに隠しページ（Off）で 1 枚出来、2 枚目は出来ない。行と使わない言葉を書くのは利用者だけ。
// 見せる・隠す（glossary-switch）のは利用者と管理者のワークルームの AI だけ。隠れている間は書けない。分類ごとの並び
import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../../web/src/core/actor"
import { backyardIdOf } from "../../../../web/src/core/folders"
import { type PerformedIn, performIn, type World } from "../../../../web/src/core/perform-world"
import { REMOVED, withCounters, withRecords } from "../../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { PROJECT_GLOSSARY, termGroupsOf } from "../../../../web/src/plugins/page-types/project-glossary/glossary"
import { ONE_GLOSSARY } from "../../../../web/src/plugins/page-types/project-glossary/permission"
import { CORE_CATALOG, libraryWith } from "../../../support"

const PROJECT_INFO = "@matomezu/taskboard:project-info"
const G = (id: string) => `@matomezu/project-glossary:${id}`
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

// プロジェクト情報のバックヤードの在る世界で、行って書いた物を重ねていく。ワークルーム a（管理者）・b と、プロジェクトを 1 つ作っておく
function world() {
  const library = libraryWith([])
  const yards = Object.fromEntries(
    [PROJECT_INFO, "@matomezu/base:admin-book", "@matomezu/base:tickets-history"].map(b => [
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
  const act = (actor: Actor, action: string, args: unknown, on?: { record?: string; book?: string; page?: string }) => {
    const done = performIn(w, action, args, on as never, {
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
        pages: withRows(w.pages, done.changes?.pages as Record<string, unknown> | undefined),
        folders: withRows(w.folders, done.changes?.folders as Record<string, unknown> | undefined),
        ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
        counters: withCounters(w.counters, done.counters),
      }
    return done
  }
  const room = (name: string) =>
    act(USER, "@matomezu/base:workroom-add", { name, bird: "inko" }).result?.workroom as string
  const a = room("a")
  const b = room("b")
  expect(act(USER, "@matomezu/base:admin-set", { workroom: a }).ok).toBe(true)
  const project = act(USER, "@matomezu/taskboard:project-add", {}).result?.project as string
  // プロジェクト情報のブックの、用語集のページの行（隠しページも。expect が書き換えないよう写す）
  const glossaries = () => {
    const yard = w.folders[backyardIdOf(PROJECT_INFO)] as { lineup: readonly { id: string }[] }
    return yard.lineup.flatMap(r =>
      (w.folders[r.id] as { lineup: readonly { id: string }[] }).lineup.flatMap(e => {
        const page = w.pages[e.id] as { type?: string; hidden?: boolean; terms?: unknown; banned?: unknown }
        return page.type === PROJECT_GLOSSARY.id ? [structuredClone({ ...page, id: e.id })] : []
      }),
    )
  }
  const page = () => glossaries()[0]?.id as string
  const turn = (actor: Actor, state: "on" | "off") => act(actor, G("glossary-switch"), { project, state })
  return { act, a, b, project, glossaries, page, turn }
}

test("プロジェクトを作ると、プロジェクト情報のブックに用語集のページが隠しページで 1 枚出来、プロジェクトを直しても 2 枚目は出来ない", () => {
  const x = world()
  expect(x.glossaries()).toEqual([expect.objectContaining({ type: PROJECT_GLOSSARY.id, hidden: true })])
  expect(x.act(USER, "@matomezu/taskboard:project-update", { name: "改名" }, { record: x.project }).ok).toBe(true)
  expect(x.turn(USER, "on").ok).toBe(true)
  expect(x.act(USER, "@matomezu/taskboard:project-update", { name: "再改名" }, { record: x.project }).ok).toBe(true)
  expect(x.glossaries()).toHaveLength(1)
  expect(x.glossaries()[0]).not.toHaveProperty("hidden")
})

test("用語集のページは書庫から作れず、1 冊のブックに 2 枚在る結果は認可ステップ one-glossary が断る", () => {
  const x = world()
  x.turn(USER, "on")
  expect(x.act(USER, "@matomezu/base:page-create", { type: PROJECT_GLOSSARY.id, title: "2 枚目" }).ok).toBe(false)
  const glossary = { kind: "page", id: x.page(), type: PROJECT_GLOSSARY.id }
  const folderOf = (pages: readonly object[]) => ({ id: "f", title: "F", folderRole: "book", lineup: pages })
  const keeps = (after: object) => ONE_GLOSSARY.keeps?.({ kind: "folder", after } as never)
  expect(keeps(folderOf([glossary]))).toBe(true)
  expect(keeps(folderOf([glossary, { ...glossary, id: "other" }]))).toBe(false)
})

test("行と使わない言葉を書けるのは利用者だけ（AI は管理者でも書けない）。base のページのフィールドでも書けない", () => {
  const x = world()
  x.turn(USER, "on")
  const on = { page: x.page() }
  const term = { term: "用語提案", meaning: "AI が用語集に言葉を足す頼み", category: "ブックの中身" }
  expect(x.act(ai(x.a), G("term-set"), term, on)).toMatchObject({ ok: false })
  expect(x.act(ai(x.a), G("banned-set"), { word: "口", instead: "フィールド" }, on)).toMatchObject({ ok: false })
  const added = x.act(USER, G("term-set"), term, on)
  expect(added.ok).toBe(true)
  const id = added.result?.id as string
  expect(x.act(USER, G("banned-set"), { word: "口", instead: "フィールド" }, on).ok).toBe(true)
  expect(x.glossaries()[0]).toMatchObject({
    terms: [{ id, ...term }],
    banned: [{ id: expect.any(String), word: "口", instead: "フィールド" }],
  })
  expect(x.act(USER, G("term-set"), { ...term, meaning: "別" }, on)).toMatchObject({ ok: false })
  expect(x.act(USER, G("term-set"), { id, ...term, meaning: "直した" }, on).ok).toBe(true)
  expect(x.act(ai(x.a), G("term-remove"), { id }, on)).toMatchObject({ ok: false })
  expect(x.act(USER, G("term-remove"), { id }, on).ok).toBe(true)
  expect(x.glossaries()[0]?.terms).toEqual([])
  expect(
    x.act(
      USER,
      "@matomezu/base:page-update",
      { fields: { terms: [{ id: "t", term: "x", meaning: "", category: "" }] } },
      on,
    ).ok,
  ).toBe(false)
})

test("見せる・隠すのは利用者と管理者のワークルームの AI だけ。ほかの AI はプロジェクト情報の認可ステップに止められる", () => {
  const x = world()
  expect(x.turn(ai(x.b), "on")).toMatchObject({ ok: false, permission: "@matomezu/taskboard:release-note-writers" })
  expect(x.glossaries()[0]?.hidden).toBe(true)
  expect(x.turn(ai(x.a), "on").ok).toBe(true)
  expect(x.glossaries()[0]).not.toHaveProperty("hidden")
  expect(x.turn(ai(x.b), "off")).toMatchObject({ ok: false, permission: "@matomezu/taskboard:release-note-writers" })
  expect(x.turn(USER, "off").ok).toBe(true)
  expect(x.glossaries()[0]?.hidden).toBe(true)
  expect(x.act(USER, G("glossary-switch"), { project: "none", state: "on" })).toMatchObject({
    ok: false,
    reason: "no-page",
  })
})

test("隠れている（Off の）間は、利用者も行を書けない。On に戻すと行が残っている", () => {
  const x = world()
  x.turn(USER, "on")
  const on = { page: x.page() }
  expect(x.act(USER, G("term-set"), { term: "語", meaning: "", category: "" }, on).ok).toBe(true)
  x.turn(USER, "off")
  expect(x.act(USER, G("term-set"), { term: "別", meaning: "", category: "" }, on)).toMatchObject({ ok: false })
  x.turn(USER, "on")
  expect(x.glossaries()[0]?.terms).toEqual([expect.objectContaining({ term: "語" })])
})

test("用語の行は分類ごとに並べ、分類は初めて出た順、分類の無い行は末尾、分類の中は用語の順", () => {
  const row = (term: string, category: string) => ({ id: term, term, meaning: "", category })
  const groups = termGroupsOf(
    [row("い", ""), row("す", "画面"), row("か", "中身"), row("あ", "画面"), row("う", "")],
    "ja",
  )
  expect(groups.map(g => [g.category, g.terms.map(t => t.term)])).toEqual([
    ["画面", ["あ", "す"]],
    ["中身", ["か"]],
    ["", ["い", "う"]],
  ])
})
