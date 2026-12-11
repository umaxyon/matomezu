// 隠しページで生まれるタイプ（PageTypeDef の hideable が BORN_HIDDEN）と、隠しページにする・戻すアクションが許可スコープの backyardPage で名乗るページ
// （フォローステップが作るページは test/core/follow-entries.test.ts）
import { expect, test } from "bun:test"
import { z } from "zod"
import { defineAction } from "../../web/src/core/def/action"
import { BORN_HIDDEN } from "../../web/src/core/def/page-type"
import type { PermissionDef } from "../../web/src/core/def/permission"
import { backyardIdOf, HOME_ID, type Library } from "../../web/src/core/folders"
import { isAbsent } from "../../web/src/core/folders-tree"
import { performIn, permittedIn, type World } from "../../web/src/core/perform-world"
import { applied, base, ctxOf, library, worldOf } from "../hidden-pages"
import { DRAWING, drawingPage, SLIDE, testBook } from "../lineup"
import { libraryWith } from "../support"

const born = ctxOf(BORN_HIDDEN)

// 行った答えの変わりの中の、新しく足したページ（世界 world に無かった物）の行
const madeIn = (world: World, done: ReturnType<typeof performIn>) =>
  done.ok ? Object.entries(done.changes?.pages ?? {}).filter(([id]) => !(id in world.pages)) : []

test("隠しページで生まれるタイプのページは、アクションで作ると隠しページで入り、作った後の書庫で無い物になる（ブックが対象・書庫が対象のどちらも）", () => {
  const world = worldOf(library())
  const added = performIn(world, base("page-add"), { type: DRAWING, title: "新" }, { book: "b1" }, ctxOf(BORN_HIDDEN))
  const made = madeIn(world, added)
  expect(made.map(([, row]) => row)).toEqual([expect.objectContaining({ type: DRAWING, hidden: true })])
  expect(isAbsent(applied(world, added), made[0]![0])).toBe(true)
  const created = performIn(world, base("page-create"), { type: DRAWING, folder: "b1", title: "新" }, undefined, born)
  expect(madeIn(world, created).map(([, row]) => row)).toEqual([expect.objectContaining({ hidden: true })])
})

test("隠しページで生まれると名乗らないタイプのページは、hideable を名乗っていても見えるページで入る", () => {
  const world = worldOf(library())
  const done = performIn(world, base("page-add"), { type: DRAWING, title: "新" }, { book: "b1" }, ctxOf(true))
  const made = madeIn(world, done)
  expect(made).toHaveLength(1)
  expect(made[0]![1]).not.toHaveProperty("hidden")
  // スライド（hideable が true）は、図面が隠しページで生まれる台帳でも見えるページで入る
  const slide = performIn(
    world,
    base("page-create"),
    { type: SLIDE, folder: "b1", title: "S", into: { newBinder: "束" } },
    undefined,
    born,
  )
  expect(slide.ok).toBe(true)
  // 作ったバインダのバインダ背景のページも、見えるページで入る
  expect(madeIn(world, slide).map(([, row]) => row)).toEqual([
    expect.not.objectContaining({ hidden: true }),
    expect.not.objectContaining({ hidden: true }),
  ])
})

test("前から在るページ（id が前に在った物）は、隠しページで生まれるタイプでも隠し直さない。見えるページの複製は新しいページなので隠して入れる", () => {
  const world = worldOf(library())
  const moved = performIn(world, base("page-move"), { page: "p3", index: 0 }, { book: "b1" }, born)
  expect(applied(world, moved).pages.p3).not.toHaveProperty("hidden")
  const copied = performIn(world, base("page-duplicate"), { page: "p1" }, { book: "b1" }, born)
  expect(madeIn(world, copied).map(([, row]) => row)).toEqual([expect.objectContaining({ hidden: true })])
  expect(applied(world, copied).pages.p1).not.toHaveProperty("hidden")
})

// 画面の履歴の置き直し（restores）のテスト用: 書庫のページの表を args.pages の行で置き換える
const putBack = defineAction({
  id: "test:put-back-born",
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "library",
  permissionScope: "unknown",
  history: false,
  restores: true,
  args: z.strictObject({ pages: z.record(z.string(), z.unknown()) }),
  run: (lib, args) => ({ next: { ...lib, pages: { ...lib.pages, ...args.pages } as never }, result: {} }),
})

test("画面の履歴の置き直し（restores）で消したページを同じ id で戻すときは、段に記した hidden のまま（見えていた物は隠し直さない）", () => {
  const lib = library()
  const home = lib.folders[HOME_ID]!
  const world = worldOf({
    ...lib,
    folders: { ...lib.folders, [HOME_ID]: { ...home, lineup: [...home.lineup, { kind: "page", id: "x9" }] } as never },
  })
  const put = (row: object) =>
    performIn(world, putBack.id, { pages: { x9: row } }, undefined, ctxOf(BORN_HIDDEN, [putBack]))
  const shown = put(drawingPage("x9"))
  expect(shown.ok && shown.changes?.pages.x9).not.toHaveProperty("hidden")
  const hidden = put(drawingPage("x9", { hidden: true }))
  expect(hidden.ok && hidden.changes?.pages.x9).toMatchObject({ hidden: true })
})

// バックヤード test:yard の、プロジェクト pr1 のブック g1 に、図面 q1（名前「語」）と q2（名前「別」）。pr2 のブック g2 に、図面 r1 と r2
const YARD = "test:yard"
const PROJECT = "test:project"
function yardLibrary(): Library {
  const lib = libraryWith([
    testBook("g1", "G1", [drawingPage("q1", { title: "語" }), drawingPage("q2", { title: "別" })]),
    testBook("g2", "G2", [drawingPage("r1", { title: "一" }), drawingPage("r2", { title: "二" })]),
  ])
  const home = lib.folders[HOME_ID]!
  const id = backyardIdOf(YARD)
  return {
    pages: lib.pages,
    folders: {
      ...lib.folders,
      [HOME_ID]: { ...home, lineup: [] } as never,
      [id]: {
        folderRole: "backyard",
        id,
        backyard: YARD,
        lineup: [
          { kind: "book", id: "g1", workKey: { subject: PROJECT, id: "pr1" } },
          { kind: "book", id: "g2", workKey: { subject: PROJECT, id: "pr2" } },
        ],
      },
    },
  }
}

// プロジェクトのブックの、名前が title の図面を、hidden のとおりに隠しページにする・戻す（許可スコープの backyardPage で名乗る）
const hideNamed = defineAction({
  id: "test:hide-named",
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "library",
  permissionScope: {
    backyardPage: {
      backyard: YARD,
      workKey: { subject: PROJECT, id: "project" },
      type: DRAWING,
      fields: { title: "title" },
    },
    where: "hide",
  },
  history: false,
  args: z.strictObject({ project: z.string(), title: z.string(), hidden: z.boolean() }),
  run: (lib, args, ctx) => {
    const id = ctx.namedPage!
    const { hidden: _, ...page } = lib.pages[id]!
    const next = args.hidden ? { ...page, hidden: true as const } : page
    return { next: { ...lib, pages: { ...lib.pages, [id]: next } }, result: { page: id } }
  },
})

// プロジェクトのブックの図面を、名前を言わずに名乗る（ブックに図面が 2 枚在れば、2 枚当たる）
const hideByType = defineAction({
  id: "test:hide-by-type",
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "library",
  history: false,
  run: hideNamed.run as never,
  permissionScope: {
    backyardPage: { backyard: YARD, workKey: { subject: PROJECT, id: "project" }, type: DRAWING },
    where: "hide",
  },
  args: z.strictObject({ project: z.string(), hidden: z.boolean() }),
})

const hideIn = (world: World, args: object, ctx = ctxOf(true, [hideNamed, hideByType])) =>
  performIn(world, hideNamed.id, args, undefined, ctx)

test("backyardPage で名乗ったページは、core が素の書庫で解き、見えていても隠れていても当たる", () => {
  const world = worldOf(yardLibrary())
  const hidden = hideIn(world, { project: "pr1", title: "語", hidden: true })
  expect(hidden).toMatchObject({ ok: true, result: { page: "q1" } })
  const after = worldOf(applied(world, hidden))
  expect(after.pages.q1?.hidden).toBe(true)
  const shown = hideIn(after, { project: "pr1", title: "語", hidden: false })
  expect(shown).toMatchObject({ ok: true, result: { page: "q1" } })
  expect(applied(after, shown).pages.q1).not.toHaveProperty("hidden")
})

test("backyardPage で名乗ったページが当たらなければ no-page、2 枚以上当たれば断る。行う前の問いも同じ答え", () => {
  const world = worldOf(yardLibrary())
  const ctx = ctxOf(true, [hideNamed, hideByType])
  const asked = (id: string, args: object) => permittedIn(world, id, args, undefined, ctx)
  expect(hideIn(world, { project: "pr1", title: "無い", hidden: true })).toMatchObject({ ok: false, reason: "no-page" })
  expect(asked(hideNamed.id, { project: "pr1", title: "無い", hidden: true })).toMatchObject({
    ok: false,
    reason: "no-page",
  })
  expect(hideIn(world, { project: "pr9", title: "語", hidden: true })).toMatchObject({ ok: false, reason: "no-page" })
  const byType = (project: string) => performIn(world, hideByType.id, { project, hidden: true }, undefined, ctx)
  expect(byType("pr2")).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining("more than one page"),
  })
  expect(asked(hideByType.id, { project: "pr2", hidden: true })).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining("more than one page"),
  })
  expect(asked(hideNamed.id, { project: "pr1", title: "語", hidden: true })).toEqual({ ok: true })
})

test("backyardPage で名乗ったアクションの行う前の問いは、解いたページに出す（ブックの中のページなので、そのブックのそのエントリに）", () => {
  const asked: unknown[] = []
  const named = (q: Parameters<PermissionDef["denies"]>[0]) =>
    q.kind === "folder" && q.action.id === hideNamed.id ? [q.folder.id, q.where?.entries, q.where?.entriesChange] : null
  const watching: PermissionDef = {
    id: "test:watch",
    title: "@matomezu/base:Change pages" as never,
    aiDescription: "watches",
    denies: q => {
      const at = named(q)
      if (at) asked.push(at)
      return at !== null && (at[1] as readonly string[] | undefined)?.includes("q2") === true
    },
  }
  const ctx = ctxOf(true, [hideNamed])
  const withStep = { ...ctx, catalog: { ...ctx.catalog, permissions: new Map([[watching.id, watching]]) } }
  const world = worldOf(yardLibrary())
  expect(hideIn(world, { project: "pr1", title: "語", hidden: true }, withStep).ok).toBe(true)
  expect(asked).toEqual([["g1", ["q1"], "hide"]])
  expect(hideIn(world, { project: "pr1", title: "別", hidden: true }, withStep)).toMatchObject({
    ok: false,
    reason: "denied",
    book: "g1",
  })
})
