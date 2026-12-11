// ブック・ページを見るフォローステップ（core/mediator/follow-entries.ts・follow.ts）: アクションが変えたブック・ページのうち、
// バックヤードの物（booksIn）か、あるタイプのページ（pagesOfType）に応じる。ページ・ブック・書庫が対象のアクションのどれでも当たり、
// 応じた変わりにはレコードを見るステップがさらに応じる。フォローステップがバックヤードの中にした事には応じない
import { expect, test } from "bun:test"
import { z } from "zod"
import { USER } from "../../web/src/core/actor"
import { performBulk } from "../../web/src/core/bulk"
import type { ActionDef, ActionOn } from "../../web/src/core/def/action"
import type { EntryFollowStepDef, FollowedEntryChange, FollowStepDef } from "../../web/src/core/def/follow-step"
import { BORN_HIDDEN } from "../../web/src/core/def/page-type"
import type { SubjectDef } from "../../web/src/core/def/subject"
import { HOME_ID, type Library } from "../../web/src/core/folders"
import { performIn, type World } from "../../web/src/core/perform-world"
import { REMOVED } from "../../web/src/core/records"
import { BUILTIN } from "../../web/src/plugins"
import { trashedEntry } from "../../web/src/plugins/base/library/moves"
import { assemble, defineBuiltin } from "../../web/src/store/plugin"
import { DRAWING, drawingPage, testBook } from "../lineup"
import { libraryWith } from "../support"

const CARD = "@ex/card:card"
const TALLY = "@ex/tally:tally"
const CENTER = "@ex/card:center"
const YARD = "@ex/card:yard"
const title = "@matomezu/base:Language" as never

const subject = (id: string, over: Record<string, unknown> = {}): SubjectDef =>
  ({
    id,
    title,
    aiDescription: id,
    record: z.strictObject({ id: z.string().min(1), label: z.string(), locked: z.literal(true).optional() }),
    ...over,
  }) as never
const action = (id: string, over: Record<string, unknown>): ActionDef =>
  ({ id: `@ex/card:${id}`, title, aiDescription: id, args: z.strictObject({}), ...over }) as never

// ページの名前を変える（ページが対象）・ブック b1 をゴミ箱に入れる（書庫が対象）・カードの名前を変える（レコードが対象。バックヤードのブックを完全に消す）
const RETITLE = action("page-retitle", {
  target: "page",
  attach: { pages: true },
  args: z.strictObject({ title: z.string() }),
  run: ((page: object, args: { title: string }) => ({ next: { ...page, title: args.title }, result: {} })) as never,
})
const TRASH = action("book-trash", {
  target: "library",
  permissionScope: "unknown",
  run: ((library: Library) => ({ next: trashedEntry(library, "b1", "2026-12-01T00:00:00.000Z"), result: {} })) as never,
})
const RENAME = action("card-rename", {
  target: CARD,
  args: z.strictObject({ label: z.string() }),
  run: ((now: object, args: { label: string }) => ({ next: { ...now, label: args.label }, result: {} })) as never,
})

// 書庫の表をそのまま書き換える、書庫が対象のアクション
const edit = (id: string, change: (l: Library) => Library) =>
  action(id, {
    target: "library",
    permissionScope: "unknown",
    run: ((library: Library) => ({ next: change(library), result: {} })) as never,
  })
// 書庫の表を、型を問わずに書き換える（テストの中だけ）
type Tables = {
  pages: Record<string, Record<string, unknown>>
  folders: Record<string, { lineup: readonly unknown[] }>
}
const loose = (change: (t: Tables) => Tables) => (l: Library) => change(l as never) as never as Library
const EDITS: ActionDef[] = [
  edit(
    "page-made",
    loose(t => ({
      pages: { ...t.pages, p3: { ...t.pages.p2, id: "p3", title: "P3" } },
      folders: {
        ...t.folders,
        b2: { ...t.folders.b2, lineup: [...(t.folders.b2?.lineup ?? []), { kind: "page", id: "p3" }] },
      },
    })),
  ),
  edit(
    "page-turned",
    loose(t => ({ ...t, pages: { ...t.pages, p2: { ...t.pages.p2, orientation: "portrait" } } })),
  ),
  edit(
    "page-removed",
    loose(t => {
      const { p2: _, ...pages } = t.pages
      return { pages, folders: { ...t.folders, b2: { ...t.folders.b2, lineup: [] } } }
    }),
  ),
  action("book-grown", {
    target: "book",
    permissionScope: "book",
    attach: { books: true },
    run: ((book: { lineup: readonly { id: string }[] }) => ({
      next: { ...book, lineup: [...book.lineup, { ...book.lineup[0], id: "p9", title: "P9" }] },
      result: {},
    })) as never,
  }),
]

// 応じた変わりを 1 件ずつタリーに書く（id はブック・ページの id、名前は変わりの種類）
const tallyOf = (c: FollowedEntryChange) => ({
  records: [{ subject: TALLY, id: `t-${c.id}`, record: { id: `t-${c.id}`, label: c.kinds.join(",") } } as never],
})
const IN_YARD: EntryFollowStepDef = { watches: { booksIn: YARD }, writes: [TALLY as never], follow: tallyOf }
const DRAWINGS: EntryFollowStepDef = { watches: { pagesOfType: DRAWING }, writes: [TALLY as never], follow: tallyOf }
// タリーの変わりに応じて、カードの名前を写す（レコードを見るステップが、ブック・ページの応じた変わりにさらに応じる）
const ECHO_TALLY: FollowStepDef = {
  watches: TALLY as never,
  writes: [CARD as never],
  follow: c =>
    c.after === "removed"
      ? {}
      : {
          records: [
            {
              subject: CARD,
              id: "c1",
              record: { id: "c1", label: (c.after as unknown as { label: string }).label },
            } as never,
          ],
        },
}

const catalogOf = (steps: readonly (FollowStepDef | EntryFollowStepDef)[], center: unknown = "all") =>
  assemble(
    [
      ...BUILTIN,
      defineBuiltin({
        id: "@ex/card",
        subjects: [subject(CARD)],
        backyards: [{ id: YARD }],
        actions: [RETITLE, TRASH, RENAME, ...EDITS],
        followSteps: steps.filter(s => s === ECHO_TALLY),
        controlCenters: [{ id: CENTER, actions: [TRASH.id, ...EDITS.map(e => e.id)], subjects: center }],
      } as never),
      defineBuiltin({
        id: "@ex/tally",
        subjects: [subject(TALLY, { lockable: true })],
        followSteps: steps.filter(s => s !== ECHO_TALLY),
      } as never),
    ],
    [],
    CENTER,
  ).catalog.core

// ブック b1（ページ p1）をバックヤード YARD に、ブック b2（ページ p2）を書庫ホームに置いた状態
const world = (records: World["records"] = {}): World => {
  const yardId = `library-backyard-${YARD}`
  const library = libraryWith([testBook("b1", "B1", [drawingPage("p1")]), testBook("b2", "B2", [drawingPage("p2")])])
  return {
    pages: library.pages,
    folders: {
      ...library.folders,
      [HOME_ID]: { folderRole: "home", id: HOME_ID, lineup: [{ kind: "book", id: "b2" }] },
      [yardId]: {
        folderRole: "backyard",
        id: yardId,
        backyard: YARD,
        lineup: [{ kind: "book", id: "b1", workKey: { subject: CARD, id: "c1" } }],
      } as never,
    },
    settings: {},
    annotations: {},
    counters: {},
    records: { [CARD]: { c1: { id: "c1", label: "a" } }, ...records },
  }
}
const at = { newId: () => "z", now: "2026-12-01T00:00:00.000Z", today: "2026-12-01" }
const perform = (
  steps: readonly (FollowStepDef | EntryFollowStepDef)[],
  id: string,
  args: unknown,
  on: ActionOn | undefined,
  w: World = world(),
  center?: unknown,
) =>
  performIn(w, `@ex/card:${id}`, args, on, {
    catalog: catalogOf(steps, center),
    controlCenter: CENTER,
    lang: "en",
    actor: USER,
    ...at,
  })
const tallies = (done: ReturnType<typeof perform>) =>
  done.ok
    ? (done.records ?? []).filter(r => r.subject === TALLY).map(r => `${r.id}:${(r.record as { label: string }).label}`)
    : done

test("どのアクションの道でも、見るブック・ページの変わりにだけ応じ、変わりの種類を渡す", () => {
  const rows: [
    string,
    readonly (FollowStepDef | EntryFollowStepDef)[],
    string,
    unknown,
    ActionOn | undefined,
    string[],
  ][] = [
    ["バックヤードのブックのページの名前", [IN_YARD], "page-retitle", { title: "X" }, { page: "p1" }, ["t-p1:title"]],
    ["バックヤードの外のページは見ない", [IN_YARD], "page-retitle", { title: "X" }, { page: "p2" }, []],
    ["タイプで見れば、どこのページでも", [DRAWINGS], "page-retitle", { title: "X" }, { page: "p2" }, ["t-p2:title"]],
    // ゴミ箱に入れたブックの中のページは、置き場の変わり（ゴミ箱の中か）として渡す
    ["ゴミ箱に入れたブックの中のページ", [DRAWINGS], "book-trash", {}, undefined, ["t-p1:place"]],
    ["作ったページ", [DRAWINGS], "page-made", {}, undefined, ["t-p3:made"]],
    ["名前のほかが変わったページ", [DRAWINGS], "page-turned", {}, undefined, ["t-p2:content"]],
    ["完全に消えたページ", [DRAWINGS], "page-removed", {}, undefined, ["t-p2:removed"]],
    [
      "バックヤードのブックに足したページと、そのブック",
      [IN_YARD],
      "book-grown",
      {},
      { book: "b1" },
      ["t-p9:made", "t-b1:content"],
    ],
  ]
  const moved = world()
  // ゴミ箱に入れる b1 は書庫ホームのブックにする（バックヤードからはゴミ箱に入れられない）
  const home = {
    ...moved,
    folders: {
      ...moved.folders,
      [HOME_ID]: {
        folderRole: "home",
        id: HOME_ID,
        lineup: [
          { kind: "book", id: "b2" },
          { kind: "book", id: "b1" },
        ],
      },
      [`library-backyard-${YARD}`]: {
        folderRole: "backyard",
        id: `library-backyard-${YARD}`,
        backyard: YARD,
        lineup: [],
      },
    } as never,
  }
  for (const [name, steps, id, args, on, want] of rows)
    expect([name, tallies(perform(steps, id, args, on, id === "book-trash" ? home : world()))]).toEqual([name, want])
})

test("ブック・ページに応じて書いたレコードに、レコードを見るステップがさらに応じる", () => {
  const done = perform([IN_YARD, ECHO_TALLY], "page-retitle", { title: "X" }, { page: "p1" })
  expect(done).toMatchObject({
    ok: true,
    records: [
      { subject: TALLY, id: "t-p1", record: { id: "t-p1", label: "title" } },
      { subject: CARD, id: "c1", record: { id: "c1", label: "title" } },
    ],
    followed: [
      { subject: TALLY, id: "t-p1" },
      { subject: CARD, id: "c1" },
    ],
  })
})

test("フォローステップがバックヤードの中にした事（ブックを完全に消す）には応じない。台帳もそれを輪と数えない", () => {
  const PURGE: FollowStepDef = {
    watches: CARD as never,
    writes: [],
    backyards: [YARD],
    follow: c => ({ backyard: [{ backyard: YARD, key: { subject: CARD, id: c.id }, does: "purge" }] }),
  }
  // ブック・ページを見るステップがカードを書き、カードを見るステップがバックヤードのブックを消しても、台帳は断らない
  const WRITES_CARD: EntryFollowStepDef = { ...IN_YARD, writes: [CARD as never], follow: () => ({}) }
  const c = assemble(
    [
      ...BUILTIN,
      defineBuiltin({
        id: "@ex/card",
        subjects: [subject(CARD)],
        backyards: [{ id: YARD }],
        actions: [RETITLE, TRASH, RENAME],
        followSteps: [PURGE, WRITES_CARD],
        controlCenters: [{ id: CENTER, actions: [], subjects: "all" }],
      } as never),
    ],
    [],
    CENTER,
  ).catalog.core
  const done = performIn(
    world(),
    RENAME.id,
    { label: "b" },
    { record: "c1" },
    {
      catalog: c,
      controlCenter: CENTER,
      lang: "en",
      actor: USER,
      ...at,
    },
  )
  expect(done).toMatchObject({ ok: true, changes: { pages: { p1: REMOVED }, folders: { b1: REMOVED } } })
  expect((done as { followed?: unknown }).followed).toBeUndefined()
  // レコードが対象のアクションは、自分ではページとフォルダを変えない（応じた分は画面の履歴に入れない）
  expect(done).toMatchObject({ actionChanges: { pages: {}, folders: {} } })
})

test("バルクは、フォローステップだけがバックヤードの中で変えた物を followOnly で返し、書庫の履歴の分に入れない", () => {
  // ページ p2 の名前が変わったら、バックヤードのブック b1 の名前を変える
  const RETITLE_YARD: EntryFollowStepDef = {
    watches: { pagesOfType: DRAWING },
    writes: [],
    backyards: [YARD],
    follow: c =>
      c.id === "p2"
        ? { backyard: [{ backyard: YARD, key: { subject: CARD, id: "c1" }, does: "retitle", title: "Y" }] }
        : {},
  }
  const catalog = assemble(
    [
      ...BUILTIN,
      defineBuiltin({
        id: "@ex/card",
        subjects: [subject(CARD)],
        backyards: [{ id: YARD }],
        actions: [...EDITS],
        followSteps: [RETITLE_YARD],
        controlCenters: [{ id: CENTER, actions: EDITS.map(e => e.id), subjects: "all" }],
      } as never),
    ],
    [],
    CENTER,
  ).catalog.core
  const step = (action: string, args: unknown, on?: ActionOn) => ({ action, args, ...(on ? { on } : {}), ...at })
  const done = performBulk(world(), [step("@ex/card:page-turned", {})], {
    catalog,
    controlCenter: CENTER,
    lang: "en",
    actor: USER,
  })
  expect(done).toMatchObject({ ok: true, followOnly: ["b1"], changes: { folders: { b1: { title: "Y" } } } })
  expect(done.ok && Object.keys(done.library?.pages ?? {})).toEqual(["p2"])
  expect(done.ok && Object.keys(done.library?.folders ?? {})).toEqual([])
  // 同じバルクの中で、アクションが自分でも b1 を変えたら、followOnly に入れない
  const both = performBulk(
    world(),
    [step("@ex/card:page-turned", {}), step("@ex/card:book-grown", {}, { book: "b1" })],
    { catalog, controlCenter: CENTER, lang: "en", actor: USER },
  )
  expect(both).toMatchObject({ ok: true, changes: { folders: { b1: { title: "Y" } } } })
  expect(both.ok && both.followOnly).toBeUndefined()
  // 運ぶ値は、バルクの前の b1 に、アクションが自分で変えた分（並び）だけを当てた物（応じた名前は入らない）
  expect(both.ok && both.actionRows?.folders.b1).toMatchObject({ before: { title: "B1" }, after: { title: "B1" } })
  // 並びが逆でも同じ（前のアクションが自分で b1 を変え、後のアクションに応じて b1 の名前が変わる）
  const reversed = performBulk(
    world(),
    [step("@ex/card:book-grown", {}, { book: "b1" }), step("@ex/card:page-turned", {})],
    { catalog, controlCenter: CENTER, lang: "en", actor: USER },
  )
  expect(reversed).toMatchObject({ ok: true, changes: { folders: { b1: { title: "Y" } } } })
  expect(reversed.ok && reversed.followOnly).toBeUndefined()
})

test("隠しページで生まれたページは、ブック・ページを見るフォローステップに作ったページとして渡らない", () => {
  const bornIn = (steps: readonly EntryFollowStepDef[]) => {
    const c = catalogOf(steps)
    const drawing = { ...c.pageTypes.get(DRAWING)!, hideable: BORN_HIDDEN }
    return { ...c, pageTypes: new Map([...c.pageTypes, [DRAWING, drawing as never]]) }
  }
  const run = (steps: readonly EntryFollowStepDef[], id: string, on: ActionOn | undefined) =>
    performIn(world(), `@ex/card:${id}`, {}, on, {
      catalog: bornIn(steps),
      controlCenter: CENTER,
      lang: "en",
      actor: USER,
      ...at,
    })
  const made = run([DRAWINGS], "page-made", undefined)
  expect(made.ok && made.changes?.pages.p3).toMatchObject({ hidden: true })
  expect(tallies(made)).toEqual([])
  const grown = run([IN_YARD], "book-grown", { book: "b1" })
  expect(grown.ok && grown.changes?.pages.p9).toMatchObject({ hidden: true })
  // 隠しページを除けばブック b1 も変わっていないので、b1 の変わりも渡らない
  expect(tallies(grown)).toEqual([])
})

test("コントロールセンターは、応じて書く種類を数えない。ロックしたレコード（認可ステップ）に応じる側が当たれば、ページの操作ごと断る", () => {
  expect(tallies(perform([IN_YARD], "page-retitle", { title: "X" }, { page: "p1" }, world(), [CARD]))).toEqual([
    "t-p1:title",
  ])
  const locked = world({ [TALLY]: { "t-p1": { id: "t-p1", label: "a", locked: true } } })
  expect(perform([IN_YARD], "page-retitle", { title: "X" }, { page: "p1" }, locked)).toMatchObject({
    ok: false,
    reason: "denied",
  })
})

test("台帳に無いバックヤード・ページのタイプを見るステップは、効かずに warning を残す", () => {
  const lost = (watches: EntryFollowStepDef["watches"]) =>
    catalogOf([{ ...IN_YARD, watches }]).warnings.filter(w => w.code === "W034").length
  expect([lost({ booksIn: "@ex/card/none" }), lost({ pagesOfType: "@ex/none" }), lost(IN_YARD.watches)]).toEqual([
    1, 1, 0,
  ])
})

test("フォローステップは、隠しページを作れない（バックヤードに置くブックのページも）。隠しページで生まれるタイプのページは、土台が隠しページにして入れ、応じた結果に見えるページとして返さない", () => {
  const made = (hidden: boolean) => testBook("m1", "M", [drawingPage("m2", hidden ? { hidden: true } : {})])
  const MAKE = (hidden: boolean): FollowStepDef => ({
    watches: CARD as never,
    writes: [],
    backyards: [YARD],
    follow: () => ({
      backyard: [{ backyard: YARD, key: { subject: CARD, id: "c9" }, does: "make", book: made(hidden) }],
    }),
  })
  const run = (hidden: boolean, born = false) => {
    const assembled = assemble(
      [
        ...BUILTIN,
        defineBuiltin({
          id: "@ex/card",
          subjects: [subject(CARD)],
          backyards: [{ id: YARD }],
          actions: [RENAME],
          followSteps: [MAKE(hidden)],
          controlCenters: [{ id: CENTER, actions: [], subjects: "all" }],
        } as never),
      ],
      [],
      CENTER,
    ).catalog.core
    const drawing = { ...assembled.pageTypes.get(DRAWING)!, hideable: BORN_HIDDEN }
    const c = born
      ? { ...assembled, pageTypes: new Map([...assembled.pageTypes, [DRAWING, drawing as never]]) }
      : assembled
    return performIn(
      world(),
      RENAME.id,
      { label: "b" },
      { record: "c1" },
      { catalog: c, controlCenter: CENTER, lang: "en", actor: USER, ...at },
    )
  }
  const shown = run(false)
  expect(shown).toMatchObject({ ok: true })
  expect(shown.ok && shown.changes?.pages.m2).not.toHaveProperty("hidden")
  expect(run(true)).toMatchObject({ ok: false, reason: "refused", detail: expect.stringContaining("follow step") })
  // 隠しページで生まれるタイプなら、作ったページ m2 は隠しページで入り、ブック m1 は置かれる
  const born = run(false, true)
  expect(born.ok && born.changes?.pages.m2).toMatchObject({ hidden: true })
  expect(born.ok && born.changes?.folders.m1).toMatchObject({ folderRole: "book" })
  // プラグインが自分で hidden を書くのは、隠しページで生まれるタイプでも断る
  expect(run(true, true)).toMatchObject({ ok: false, reason: "refused" })
})
