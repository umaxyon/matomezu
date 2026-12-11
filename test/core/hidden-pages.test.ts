// 隠しページ（ページメタの hidden）: 無い物として扱う判定 isAbsent と、それを通る道（開く・perform・ブックと書庫が対象のアクション・隣のページ・名前の重なり・複製・参照エントリ）と、
// 隠しページにする・戻すアクション（where "hide"）と画面の履歴の置き直し（restores）の決まり（base の画面・画面の履歴の戻しは test/plugins/base/hidden-pages.test.ts）
import { expect, test } from "bun:test"
import { z } from "zod"
import { hiddenPutBack, lineupOf, lineupWithoutHiddenOf, pagesOf } from "../../web/src/core/book"
import { type ActionDef, defineAction } from "../../web/src/core/def/action"
import { titleClashes } from "../../web/src/core/entry-titles"
import { HOME_ID, type Library } from "../../web/src/core/folders"
import { bookOf, tablesOf } from "../../web/src/core/folders-books"
import { isAbsent, outsideBinderIn } from "../../web/src/core/folders-tree"
import { libraryWithoutHiddenOf, shownBetween } from "../../web/src/core/hidden-library"
import { openablePageMeta } from "../../web/src/core/library"
import { performIn, type World } from "../../web/src/core/perform-world"
import { REFERABLE, referenceCheck } from "../../web/src/core/references"
import type { StageLineup } from "../../web/src/core/schema/book"
import { newStage, shownPageId } from "../../web/src/core/stage"
import { followBook, openBook, openPage } from "../../web/src/core/stage-open"
import { BUILTIN } from "../../web/src/plugins"
import { assemble, type Plugin } from "../../web/src/store/plugin"
import {
  applied,
  base,
  book,
  codesOf,
  ctxOf,
  HIDE,
  hide,
  library,
  performWith,
  slide,
  UNCLAIMED,
  worldOf,
} from "../hidden-pages"
import { drawingPage, SLIDE, testBinder, testBook } from "../lineup"
import { BUILTIN_PARTS, CORE_CATALOG, libraryWith, NAMING } from "../support"

test("無い物として扱うのは、ゴミ箱の中の物と隠しページ。隠しページを入れたブックは無い物でない", () => {
  const cases: [string, boolean][] = [
    ["p1", false],
    ["p2", true],
    ["x1", true],
    ["x2", true],
    ["b1", false],
  ]
  for (const [id, gone] of cases) expect([id, isAbsent(library(), id)]).toEqual([id, gone])
})

test("隠しページは id で開けない。ブックを開くと見せる並びの最初を開き、隠しページを名指しても替えない", () => {
  expect(openablePageMeta(library(), "p2")).toBeUndefined()
  expect(openablePageMeta(library(), "x1")).toBeUndefined()
  const hiddenFirst = testBook("b1", "ブック", [drawingPage("p2", { hidden: true }), drawingPage("p1")])
  const opened = openBook(CORE_CATALOG, newStage("s1"), hiddenFirst)
  expect(shownPageId(opened.opened)).toBe("p1")
  expect(openPage(CORE_CATALOG, opened, hiddenFirst, "p2")).toBe(opened)
})

test("開いているページが隠れたら、見せる並びの隣のページを開く", () => {
  const visible = testBook("b1", "ブック", [drawingPage("p1"), drawingPage("p2"), drawingPage("p3")])
  const at = openPage(CORE_CATALOG, openBook(CORE_CATALOG, newStage("s1"), visible), visible, "p2")
  expect(shownPageId(followBook(CORE_CATALOG, at, book, visible).opened)).toBe("p3")
})

test("隠しページを宛先にした perform は no-page で断る", () => {
  expect(performIn(worldOf(library()), UNCLAIMED, {}, { page: "p2" }, ctxOf())).toMatchObject({
    ok: false,
    reason: "no-page",
  })
})

test("hideable を名乗ったタイプのページだけを隠しページにでき、名乗らないタイプは perform が断る", () => {
  const shown = libraryWith([testBook("b1", "ブック", [drawingPage("p1")])])
  const args = { entry: "p1", hidden: true }
  expect(performIn(worldOf(shown), HIDE, args, undefined, ctxOf(true))).toMatchObject({ ok: true })
  expect(performIn(worldOf(shown), HIDE, args, undefined, ctxOf(false))).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining("hideable"),
  })
})

test('隠しページかを変えてよいのは where "hide" を名乗るアクションだけ（隠すのも戻すのも）', () => {
  const shown = libraryWith([testBook("b1", "ブック", [drawingPage("p1")])])
  expect(performIn(worldOf(shown), UNCLAIMED, {}, { page: "p1" }, ctxOf())).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining('where "hide"'),
  })
  expect(performIn(worldOf(library()), HIDE, { entry: "p2", hidden: false }, undefined, ctxOf())).toMatchObject({
    ok: true,
  })
})

// hide の run を、隠しページにした後の書庫を change で変える物にしたアクション
const hideAnd = (id: string, change: (library: Library) => Library): ActionDef =>
  ({
    ...hide,
    id,
    run: (library: Library, args: { entry: string; hidden: boolean }) => {
      const done = (hide.run as unknown as (l: Library, a: unknown) => { next: Library })(library, args)
      return { next: change(done.next), result: {} }
    },
  }) as never

test('where "hide" を名乗るアクションは、名指したページの hidden のほかを変えられない（名指したページの名前も、ほかの隠しページの行も）', () => {
  const retitle = (id: string) => (l: Library) => ({
    ...l,
    pages: { ...l.pages, [id]: { ...l.pages[id]!, title: "新" } },
  })
  const world = worldOf(library())
  for (const [def, entry] of [
    [hideAnd("test:hide-retitle", retitle("p1")), "p1"],
    [hideAnd("test:hide-other", retitle("x1")), "p1"],
    [
      hideAnd("test:hide-folders", l => ({
        ...l,
        folders: { ...l.folders, b1: { ...l.folders.b1!, title: "新" } as never },
      })),
      "p1",
    ],
  ] as const)
    expect([def.id, performWith(world, def, { entry, hidden: true })]).toMatchObject([
      def.id,
      { ok: false, detail: expect.stringContaining("changes nothing but") },
    ])
  // 名指したページの hidden だけを変えれば行える
  expect(
    performWith(
      world,
      hideAnd("test:hide-plain", l => l),
      { entry: "p1", hidden: true },
    ).ok,
  ).toBe(true)
})

test('where "hide" を名乗るアクションは、名指していないページの隠しページかを変えられない', () => {
  const both = hideAnd("test:hide-both", l => ({ ...l, pages: { ...l.pages, p3: { ...l.pages.p3!, hidden: true } } }))
  expect(performWith(worldOf(library()), both, { entry: "p1", hidden: true })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("only the pages it names"),
  })
})

test('where "hide" を名乗るアクションも、writes に書いた種類のレコードを変え、matomezu ペイロードを送れる', () => {
  const MAIL = "@matomezu/base:mail"
  // 名指したページを隠し、郵便 m1 を消して、ワークルームへ 1 通送る（種類を書けるよう base のアクションにする）
  const telling = {
    ...hide,
    id: base("t-hide-telling"),
    writes: [MAIL],
    run: (...given: Parameters<typeof hide.run>) => ({
      ...(hide.run(...given) as { next: Library; result: object }),
      others: [{ subject: MAIL, id: "m1", record: "removed" }],
      payloads: [{ to: { workroom: "桜" }, text: "hidden", noRecipient: "skip" }],
    }),
  } as unknown as ActionDef
  const mail = { id: "m1", mail: base("letter"), from: "a", sentAt: "", props: { title: "t", body: "" }, order: 1 }
  const world: World = { ...worldOf(library()), records: { [MAIL]: { m1: { ...mail, senderKind: "ai" } } } }
  const done = performWith(world, telling, { entry: "p1", hidden: true })
  expect(done).toMatchObject({
    ok: true,
    records: [{ subject: MAIL, id: "m1", record: "removed" }],
    payloads: [{ to: { workroom: "桜" }, text: "hidden" }],
  })
  expect(applied(world, done).pages.p1?.hidden).toBe(true)
})

test("隠しページを戻して名前が重なれば、戻した側に番号を付ける（並びの前に在っても、元から見えていた物の名前は変えない）", () => {
  const home = libraryWith([], [drawingPage("x0", { title: "A", hidden: true }), drawingPage("o1", { title: "A" })])
  const after = applied(
    worldOf(home),
    performIn(worldOf(home), HIDE, { entry: "x0", hidden: false }, undefined, ctxOf()),
  )
  expect([after.pages.o1?.title, after.pages.x0?.title, after.pages.x0?.hidden]).toEqual(["A", "A 2", undefined])
})

// 画面の履歴の置き直し（restores）のテスト用: 書庫のページの表を args.pages の行で置き換える
const putBack = defineAction({
  id: "test:put-back",
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "library",
  permissionScope: "unknown",
  history: false,
  restores: true,
  args: z.strictObject({ pages: z.record(z.string(), z.unknown()) }),
  run: (library, args) => ({ next: { ...library, pages: { ...library.pages, ...args.pages } as never }, result: {} }),
})

test("画面の履歴の置き直し（restores）は、隠しページとして足すのを名指さなくてよいが、hideable は要り、今ある隠しページの中身は変えられない", () => {
  const lib = library()
  const world = worldOf(lib)
  const put = (pages: object, hideable = true, on: World = world) =>
    performIn(on, putBack.id, { pages }, undefined, ctxOf(hideable, [putBack as never]))
  // 消したページ x9 を、隠しページのまま戻す（書庫ホームの並びには x9 を指すエントリが残っていて、ページの行を戻す）
  const home = lib.folders[HOME_ID]!
  const before = worldOf({
    ...lib,
    folders: { ...lib.folders, [HOME_ID]: { ...home, lineup: [...home.lineup, { kind: "page", id: "x9" }] } as never },
  })
  const added = { x9: drawingPage("x9", { hidden: true }) }
  expect(put(added, true, before).ok).toBe(true)
  expect(put(added, false, before)).toMatchObject({ ok: false, detail: expect.stringContaining("hideable") })
  // 今ある隠しページの中身（ページメタでない所）は変えられない。名前（ページメタ）は戻せる
  const p2 = lib.pages.p2!
  expect(put({ p2: { ...p2, items: [{ id: "i1" }] } })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("is a hidden page"),
  })
  expect(put({ p2: { ...p2, title: "前の名" } }).ok).toBe(true)
})

test('where "hide" を名乗るアクションは history: false が要り（台帳アセンブルは E152、関数の許可スコープは perform が断る）、restores は書庫が対象で history: false のアクションだけ（E153）', () => {
  const inHistory = { ...hide, id: "test:hide-history", history: undefined }
  expect(codesOf({ ...BUILTIN_PARTS, actions: [...BUILTIN_PARTS.actions, inHistory as never] })).toContain("E152")
  for (const restores of [
    { ...putBack, id: "test:put-back-history", history: undefined },
    { ...putBack, id: "test:put-back-book", target: "book" },
  ])
    expect(codesOf({ ...BUILTIN_PARTS, actions: [...BUILTIN_PARTS.actions, restores as never] })).toContain("E153")
  const scoped = {
    ...hide,
    id: "test:hide-scoped",
    history: undefined,
    permissionScope: (args: { entry: string }) => ({
      books: [],
      creates: [],
      entries: [{ entry: args.entry, where: "hide" as const }],
    }),
  } as never as ActionDef
  expect(performWith(worldOf(library()), scoped, { entry: "p1", hidden: true })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("history: false"),
  })
})

test("restores は、ビルトインプラグインだけが書ける（追加プラグインが書けば E337）", () => {
  const extra = { id: "@ex/put", actions: [{ ...putBack, id: "@ex/put:put-back" }] } as unknown as Plugin
  expect(() => assemble(BUILTIN, [extra])).toThrow("E337")
})

test("隠しページにする・戻すのは、ロック中の物も、答えの形を書いたタイプのページも、ブックの中でも外でも止めない", () => {
  const ctx = ctxOf()
  const drawing = ctx.catalog.pageTypes.get("@matomezu/drawing:drawing")!
  const answers = { schema: z.string(), problem: () => null, aiAnswer: () => "" }
  const catalog = {
    ...ctx.catalog,
    pageTypes: new Map(ctx.catalog.pageTypes).set(drawing.id, { ...drawing, answer: answers }),
  }
  const locked = testBook("b1", "ブック", [
    drawingPage("p1", { title: "前", locked: true }),
    drawingPage("p3", { title: "後" }),
  ])
  const world = worldOf(libraryWith([{ ...locked, locked: true }], [drawingPage("x1", { locked: true })]))
  for (const entry of ["p1", "x1"]) {
    const after = worldOf(
      applied(world, performIn(world, HIDE, { entry, hidden: true }, undefined, { ...ctx, catalog })),
    )
    expect([entry, performIn(after, HIDE, { entry, hidden: false }, undefined, { ...ctx, catalog }).ok]).toEqual([
      entry,
      true,
    ])
  }
})

test("名前の重なりに隠しページは数えない", () => {
  const same = testBook("b1", "ブック", [
    drawingPage("p1", { title: "A" }),
    drawingPage("p2", { title: "A", hidden: true }),
  ])
  expect(titleClashes(tablesOf([same]), NAMING)).toEqual([])
})

test("ブックの複製は隠しページを写さない", () => {
  const world = worldOf(library())
  const done = performIn(world, base("entry-duplicate"), { entry: "b1" }, undefined, ctxOf())
  const copy = bookOf(applied(world, done), (done as { result: { entry: string } }).result.entry)
  expect(copy && pagesOf(copy).map(p => p.title)).toEqual(["前", "後"])
})

test("隠した物は、元の並びで前に在った物のうち残る一番近い物の後ろへ戻る（残る物が無ければ先頭。もう在る物は戻さない）", () => {
  const was = ["a", "h1", "b", "h2", "c"].map(id => ({ id }))
  const hidden = (e: { id: string }) => e.id.startsWith("h")
  const ids = (lineup: readonly { id: string }[]) => lineup.map(e => e.id)
  expect(ids(hiddenPutBack(was, [{ id: "c" }, { id: "b" }], hidden, new Set()))).toEqual(["h1", "c", "b", "h2"])
  expect(ids(hiddenPutBack(was, [{ id: "a" }, { id: "c" }], hidden, new Set(["h2"])))).toEqual(["a", "h1", "c"])
  const unchanged = [{ id: "a" }]
  expect(hiddenPutBack(unchanged, unchanged, hidden, new Set())).toBe(unchanged)
})

// 状態 world に、ブックが対象のアクション id を宛先 on（ブックか、ブックの外のバインダ）で行った後の書庫（行えなければ、その断り）
function bookAfter(world: World, on: string, id: string, args: unknown) {
  const done = performIn(world, id, args, { book: on }, ctxOf())
  return done.ok ? applied(world, done) : done
}
const idsOf = (holder: StageLineup | undefined): unknown[] =>
  (holder?.lineup ?? []).map(e => (e.kind === "binder" ? [e.id, e.lineup.map(p => p.id)] : e.id))

test("ブックが対象のアクションは、見せる並びで index を数え、隠しページは元の入れ物に戻る。隠しページを名指せない", () => {
  const world = worldOf(library())
  expect(bookAfter(world, "b1", base("page-move"), { page: "p1", index: 5 })).toMatchObject({
    detail: expect.stringContaining("at most 1"),
  })
  expect(bookAfter(world, "b1", base("page-move"), { page: "p2", index: 0 })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("there is no page"),
  })
  const moved = bookAfter(world, "b1", base("page-move"), { page: "p3", index: 0 }) as Library
  expect(idsOf(bookOf(moved, "b1"))).toEqual(["p3", "p1", "p2"])
})

test("隠しページは、入っているバインダに付いていき、入れ物ごと消せば一緒に消え、バインダの複製には写らない", () => {
  const binder = testBinder("n1", "束", SLIDE, slide("s1"), slide("s2", { hidden: true }), slide("s3"))
  const inside = worldOf(libraryWith([testBook("b2", "ブック", [binder, drawingPage("q1")])]))
  const moved = bookAfter(inside, "b2", base("binder-move"), { binder: "n1", index: 1 }) as Library
  expect(idsOf(bookOf(moved, "b2"))).toEqual(["q1", ["n1", ["s1", "s2", "s3"]]])
  const gone = bookAfter(inside, "b2", base("binder-remove"), { binder: "n1" }) as Library
  expect([idsOf(bookOf(gone, "b2")), "s2" in gone.pages]).toEqual([["q1"], false])
  const copied = bookAfter(inside, "b2", base("binder-duplicate"), { binder: "n1" }) as Library
  const [, copy] = bookOf(copied, "b2")?.lineup ?? []
  expect(copy?.kind === "binder" && copy.lineup.map(p => p.title)).toEqual(["s1", "s3"])
  // ブックの外のバインダを、書庫の entry-duplicate で写すときも
  const outside = worldOf(libraryWith([], [binder]))
  const done = performIn(outside, base("entry-duplicate"), { entry: "n1" }, undefined, ctxOf())
  const after = applied(outside, done)
  expect(
    outsideBinderIn(after, (done as { result: { entry: string } }).result.entry)?.lineup.map(p => p.title),
  ).toEqual(["s1", "s3"])
  expect(outsideBinderIn(after, "n1")?.lineup.map(p => p.id)).toEqual(["s1", "s2", "s3"])
})

test('書庫が対象のアクションの run は隠しページ抜きの書庫を受け、隠しページは元の入れ物に戻る（where "hide" を名乗るアクションは素の書庫）', () => {
  const world = worldOf(library())
  const seen: Library[] = []
  const spy = defineAction({
    id: "test:spy",
    title: "@matomezu/base:Change pages",
    aiDescription: "",
    target: "library",
    permissionScope: "unknown",
    args: z.strictObject({}),
    run: lib => {
      seen.push(lib)
      return { next: lib, result: {} }
    },
  })
  const same = performWith(world, spy as never, {})
  expect([same.ok, (same as { changes?: unknown }).changes]).toEqual([true, undefined])
  const [got] = seen
  expect(["p2" in (got?.pages ?? {}), "x1" in (got?.pages ?? {}), got?.folders.b1?.lineup.map(r => r.id)]).toEqual([
    false,
    false,
    ["p1", "p3"],
  ])
  const after = applied(world, performIn(world, base("entry-remove"), { entry: "p1" }, undefined, ctxOf()))
  expect([idsOf(bookOf(after, "b1")), after.pages.p2]).toMatchObject([["p2", "p3"], { hidden: true }])
  expect(performIn(world, HIDE, { entry: "p2", hidden: false }, undefined, ctxOf())).toMatchObject({ ok: true })
})

test("ブックの外のバインダの見える物を全部よそへ動かしても、隠しページは消えず、隠しページだけのバインダ（無い物）として元の所に残る", () => {
  const binder = testBinder("n1", "束", SLIDE, slide("a"), slide("h", { hidden: true }))
  const other = testBinder("n2", "束2", SLIDE, slide("z"))
  const world = worldOf(libraryWith([testBook("b1", "本", [drawingPage("q1")])], [binder, other]))
  const after = applied(world, performIn(world, base("entry-move"), { entry: "a", into: "n2" }, undefined, ctxOf()))
  expect([after.folders.n1?.lineup, after.folders[HOME_ID]?.lineup.map(e => e.id), after.pages.h]).toMatchObject([
    [{ kind: "page", id: "h" }],
    ["b1", "n1", "n2"],
    { hidden: true },
  ])
  expect([isAbsent(after, "n1"), libraryWithoutHiddenOf(after).folders[HOME_ID]?.lineup.map(e => e.id)]).toEqual([
    true,
    ["b1", "n2"],
  ])
  // ブックの外のバインダの見える物を、バインダに行うアクションで消しても、ブックの中のバインダを空に見せても、隠しページは残る
  const removed = bookAfter(world, "n1", base("page-remove"), { page: "a" }) as Library
  expect([removed.folders.n1?.lineup, "h" in removed.pages]).toEqual([[{ kind: "page", id: "h" }], true])
  const inBook = worldOf(
    libraryWith([
      testBook("b2", "本", [
        testBinder("m1", "束", SLIDE, slide("c"), slide("g", { hidden: true })),
        drawingPage("q2"),
      ]),
    ]),
  )
  const emptied = bookAfter(inBook, "b2", base("page-remove"), { page: "c" }) as Library
  expect([emptied.folders.m1?.lineup, "g" in emptied.pages]).toEqual([[{ kind: "page", id: "g" }], true])
  // 利用者がバインダをゴミ箱へ入れれば、隠しページも一緒にゴミ箱へ行く
  const trashed = applied(world, performIn(world, base("entry-trash"), { entry: "n1" }, undefined, ctxOf()))
  expect([trashed.folders.n1?.lineup.map(e => e.id), isAbsent(trashed, "h")]).toEqual([["a", "h"], true])
})

test("書庫が対象のアクションも、隠しページを無い物として断る", () => {
  const world = worldOf(library())
  const cases: [string, object][] = [
    ["entry-trash", { entry: "x1" }],
    ["entry-move", { entry: "x1", into: "b1" }],
    ["entry-duplicate", { entry: "x1" }],
    ["entry-duplicate", { entry: "p2" }],
    ["entry-remove", { entry: "p2" }],
    ["entry-rename", { entry: "p2", title: "新" }],
  ]
  // 隠していなければ、どれも行える
  const shown = worldOf(
    libraryWith(
      [testBook("b1", "ブック", [drawingPage("p1", { title: "前" }), drawingPage("p2", { title: "秘密" })])],
      [drawingPage("x1", { title: "外" })],
    ),
  )
  for (const [id, args] of cases) {
    expect([id, performIn(world, base(id), args, undefined, ctxOf())]).toMatchObject([
      id,
      { ok: false, reason: "refused" },
    ])
    expect([id, performIn(shown, base(id), args, undefined, ctxOf())]).toMatchObject([id, { ok: true }])
  }
})

test("新しい参照エントリは、ゴミ箱の中の物と同じく、隠しページを指せない", () => {
  const libraryOf = (hidden: boolean) =>
    libraryWith([book, testBook("b9", "別", [drawingPage("q9")])], [drawingPage("x1", hidden ? { hidden } : {})])
  const two = libraryOf(true)
  expect(referenceCheck(two, "b9", { kind: "page", id: "x1" })).toBe("no-target")
  expect(referenceCheck(two, "b9", { kind: "page", id: "p2" })).toBe("no-target")
  expect(referenceCheck(two, "b9", { kind: "page", id: "p1" })).toBe(REFERABLE)
  const of = { kind: "page", id: "x1" }
  for (const hidden of [true, false]) {
    const world = worldOf(libraryOf(hidden))
    const added = [
      performIn(world, base("reference-add"), { of }, { book: "b9" }, ctxOf()).ok,
      performIn(world, base("library-reference-add"), { book: "b9", of }, undefined, ctxOf()).ok,
    ]
    expect([hidden, added]).toEqual([hidden, [!hidden, !hidden]])
  }
})

test("書庫が対象のアクションの index は、見せる並び（隠しページを除く）で数える", () => {
  const home = libraryWith(
    [],
    [
      drawingPage("x1", { title: "x1", hidden: true }),
      drawingPage("o1", { title: "o1" }),
      drawingPage("o2", { title: "o2" }),
    ],
  )
  const move = (entry: string, index: number) =>
    performIn(worldOf(home), base("entry-move"), { entry, into: HOME_ID, index }, undefined, ctxOf())
  const after = applied(worldOf(home), move("o2", 0))
  expect(lineupWithoutHiddenOf(after.folders[HOME_ID]!, after.pages).lineup.map(e => e.id)).toEqual(["o2", "o1"])
  // 見せる並びの長さを越える index は断る（隠しページの分は数えない）
  expect(move("o1", 2).ok).toBe(false)
  // ブックの並びに置く参照エントリも、見せる並びで数える（p1・p2〈隠しページ〉・p3 の 1 番目は p3 の前）
  const two = libraryWith([book, testBook("b9", "別", [drawingPage("q9")])])
  const added = performIn(
    worldOf(two),
    base("library-reference-add"),
    { book: "b1", of: { kind: "page", id: "q9" }, index: 1 },
    undefined,
    ctxOf(),
  )
  expect(lineupOf(bookOf(applied(worldOf(two), added), "b1")!).map(e => e.kind)).toEqual([
    "page",
    "page",
    "reference",
    "page",
  ])
})

test("中が隠しページだけのブックの外のバインダは、無い物として扱う（名前の重なりにも数えない）", () => {
  const binder = testBinder("n1", "束", SLIDE, slide("s1", { hidden: true }), slide("s2", { hidden: true }))
  const lib = libraryWith([testBook("b9", "別", [drawingPage("q9")])], [binder, drawingPage("o1")])
  expect(isAbsent(lib, "n1")).toBe(true)
  expect(libraryWithoutHiddenOf(lib).folders[HOME_ID]!.lineup.map(e => e.id)).not.toContain("n1")
  expect(referenceCheck(lib, "b9", { kind: "binder", id: "n1" })).toBe("no-target")
  expect(performIn(worldOf(lib), base("binder-duplicate"), { binder: "n1" }, { book: "n1" }, ctxOf()).ok).toBe(false)
  expect(performIn(worldOf(lib), base("entry-rename"), { entry: "o1", title: "束" }, undefined, ctxOf()).ok).toBe(true)
  const one = libraryWith([], [testBinder("n1", "束", SLIDE, slide("s1", { hidden: true }), slide("s2"))])
  expect(isAbsent(one, "n1")).toBe(false)
})

test("ブックの外のバインダの見える物 1 枚をフォルダへ出すと、1 枚のバインダに見えるのでバインダごと動き、隠しページも付いていく", () => {
  const binder = testBinder("n1", "束", SLIDE, slide("a"), slide("h", { hidden: true }))
  const lib = libraryWith([testBook("b1", "本", [drawingPage("q1")])], [binder])
  const folder = { folderRole: "folder" as const, id: "f1", title: "棚", lineup: [] }
  const world = worldOf({
    ...lib,
    folders: {
      ...lib.folders,
      f1: folder,
      [HOME_ID]: { ...lib.folders[HOME_ID]!, lineup: [...lib.folders[HOME_ID]!.lineup, { kind: "folder", id: "f1" }] },
    } as Library["folders"],
  })
  const after = applied(world, performIn(world, base("entry-move"), { entry: "a", into: "f1" }, undefined, ctxOf()))
  expect([after.folders.f1?.lineup, after.folders.n1?.lineup.map(e => e.id), after.pages.h]).toMatchObject([
    [{ kind: "binder", id: "n1" }],
    ["a", "h"],
    { hidden: true },
  ])
  expect(after.folders[HOME_ID]?.lineup.map(e => e.id)).toEqual(["b1", "f1"])
})

test("AI でない者も、バインダの中のクエスチョンのページを隠しページにして戻せる（ブックの中でも外でも。question-by-ai は止めない）", () => {
  const ctx = ctxOf()
  const slideType = ctx.catalog.pageTypes.get(SLIDE)!
  const answers = { schema: z.string(), problem: () => null, aiAnswer: () => "" }
  const catalog = {
    ...ctx.catalog,
    pageTypes: new Map(ctx.catalog.pageTypes).set(SLIDE, { ...slideType, answer: answers }),
  }
  const world = worldOf(
    libraryWith(
      [testBook("b1", "ブック", [testBinder("m1", "問い", SLIDE, slide("c1"), slide("c2")), drawingPage("q1")])],
      [testBinder("n1", "問い", SLIDE, slide("d1"), slide("d2"))],
    ),
  )
  for (const entry of ["c1", "d1"]) {
    const hid = performIn(world, HIDE, { entry, hidden: true }, undefined, { ...ctx, catalog })
    expect([entry, hid.ok ? true : hid]).toEqual([entry, true])
    const after = worldOf(applied(world, hid))
    const shown = performIn(after, HIDE, { entry, hidden: false }, undefined, { ...ctx, catalog })
    expect([entry, shown.ok ? true : shown]).toEqual([entry, true])
  }
})

test("認可ステップに見せる前と後（shownBetween）は、隠しページを入れたまま変わらなかったフォルダの行を、前と後で同じ値にする（変わっていないブックを確かめ直さない）", () => {
  const was = libraryWith([testBook("h1", "H", [drawingPage("v1"), drawingPage("v2", { hidden: true })])])
  const now = { ...was, pages: { ...was.pages, v9: drawingPage("v9") } } as Library
  const [before, after] = shownBetween(was, now)
  expect(before.folders.h1).toBe(after.folders.h1)
  expect(lineupOf(after.folders.h1 as never).map(e => e.id)).toEqual(["v1"])
})
