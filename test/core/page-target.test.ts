// ページが対象のアクション: run はページ 1 枚だけを受け、返したページがブックの同じ所へ戻る。使えるか・認可ステップ・ブックの決まりは、ページを持っているブックで確かめる
import { expect, test } from "bun:test"
import { z } from "zod"
import { AI, AI_NOT_JOINED, USER } from "../../web/src/core/actor"
import { bindersOf, pagesOf } from "../../web/src/core/book"
import { defineAction, NO_CONTROL_CENTER } from "../../web/src/core/def/action"
import { NO_CHANGES, TRASH_ID } from "../../web/src/core/folders"
import { bookOf, tablesOf } from "../../web/src/core/folders-books"
import { withChanges } from "../../web/src/core/folders-changes"
import { idMaker, idsIn } from "../../web/src/core/ids"
import { perform, performById, runAction } from "../../web/src/core/perform"
import { NOT_IN_BOOK } from "../../web/src/core/perform-permit"
import { performIn, permittedIn } from "../../web/src/core/perform-world"
import type { ItemPage } from "../../web/src/core/placed"
import type { Book } from "../../web/src/core/schema/book"
import { blocksOf, boxData } from "../boxes"
import { drawingPage, MARKDOWN, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { CORE_CATALOG, pageOf, sequence } from "../support"

const ADD = "test:box-add"
const RETITLE = "test:retitle"
const RENAME = "test:rename"
const SWAP = "test:swap"
const LOCK = "@matomezu/base:lock"

const box = (id: string) => ({ ...boxData(id, 0, 0, id), item: "@matomezu/box:shape-nest-box" })

// ページに箱を 1 つ足す。id は、自分のページの中の id とだけ比べて振る
const add = defineAction({
  id: ADD,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "page",
  attach: { items: ["@matomezu/box:shape-nest-box"] },
  permissionScope: "page",
  args: z.strictObject({}),
  run: (page, _args, ctx) => {
    const id = idMaker(ctx.newId, idsIn(page))()
    return { next: { ...page, items: [...(page.items ?? []), box(id)] } as ItemPage, result: { id } }
  },
})

// 名指した物の見出し（箱のブロック）を変える（許可スコープは、その物）
const retitle = defineAction({
  id: RETITLE,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "page",
  attach: { pages: true },
  permissionScope: { item: "item" },
  args: z.strictObject({ item: z.string(), caption: z.string() }),
  run: (page, args) => {
    if (!page.items?.some(i => i.id === args.item)) return { declined: "item is not on the page" }
    const items = page.items.map(i => (i.id === args.item ? { ...i, blocks: blocksOf(i.id, args.caption) } : i))
    return { next: { ...page, items } as ItemPage, result: {} }
  },
})

// ページの名前を変える
const rename = defineAction({
  id: RENAME,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "page",
  attach: { pages: true },
  permissionScope: "page",
  args: z.strictObject({ title: z.string() }),
  run: (page, args) => ({ next: { ...page, title: args.title }, result: {} }),
})

// id の違うページを返す（断られる）
const swap = defineAction({
  id: SWAP,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "page",
  attach: { pages: true },
  permissionScope: "page",
  args: z.strictObject({}),
  run: page => ({ next: { ...page, id: "other" }, result: {} }),
})

// 名指したページに、アクションデリゲートで箱を足す（使えるかの問いの答えと、振った id の数を結果に返す。断られたら、そのわけで断る）
const DELEGATING = "test:delegating"
const delegating = defineAction({
  id: DELEGATING,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "book",
  attach: { books: true },
  permissionScope: { page: "page" },
  args: z.strictObject({ page: z.string(), action: z.string().default(ADD), args: z.unknown().default({}) }),
  run: (b, args, ctx) => {
    const allowed = ctx.delegate.allows({ book: b, page: args.page }, args.action, args.args)
    const done = ctx.delegate.perform({ book: b, page: args.page }, args.action, args.args)
    if (!done.ok) return { declined: done.reason === "refused" ? done.declined.declined : done.reason }
    return { next: done.next, result: { allowed, newIds: done.newIds, inner: done.result } }
  },
})

// 自分のページそのもの（held）に、アクションデリゲートでアクションを行う（ページが対象。断られたら、そのわけで断る）
const DELEGATING_HERE = "test:delegating-here"
const delegatingHere = defineAction({
  id: DELEGATING_HERE,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "page",
  attach: { pages: true },
  permissionScope: "page",
  args: z.strictObject({ action: z.string().default(ADD), args: z.unknown().default({}) }),
  run: (page, args, ctx) => {
    const allowed = ctx.delegate.allows({ held: page }, args.action, args.args)
    const done = ctx.delegate.perform({ held: page }, args.action, args.args)
    if (!done.ok) return { declined: done.reason }
    return { next: done.next, result: { allowed, newIds: done.newIds } }
  },
})

// 理由を言わずに断る
const SILENT = "test:silent"
const silent = defineAction({
  id: SILENT,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "page",
  attach: { pages: true },
  permissionScope: "page",
  args: z.strictObject({}),
  run: (() => null) as never, // 型を無視した JS のプラグインが、わけを言わずに断る
})

// ほかのレコードも変える（アクションデリゲートでは断られる）
const OTHERS = "test:others"
const others = defineAction({
  id: OTHERS,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "page",
  attach: { pages: true },
  permissionScope: "page",
  args: z.strictObject({}),
  run: page => ({ next: page, result: {}, others: [{ subject: "x", id: "y", next: {} }] }) as never,
})

// run が受けた文脈に、レコードが対象のアクションだけが受ける物が在るかを返す
const PEEK = "test:peek"
const peek = defineAction({
  id: PEEK,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "page",
  attach: { pages: true },
  permissionScope: "page",
  args: z.strictObject({}),
  run: (page, _args, ctx) => ({
    next: page,
    result: (["books", "records", "received", "number", "permittedPages"] as const).filter(k => k in ctx),
  }),
})

const catalog = {
  ...CORE_CATALOG,
  actions: new Map<string, unknown>([
    ...CORE_CATALOG.actions,
    [ADD, add],
    [RETITLE, retitle],
    [RENAME, rename],
    [SWAP, swap],
    [DELEGATING, delegating],
    [SILENT, silent],
    [DELEGATING_HERE, delegatingHere],
    [OTHERS, others],
    [PEEK, peek],
  ]),
} as unknown as typeof CORE_CATALOG

const book = testBook("b1", "ブック", [
  drawingPage("p1", { items: [box("a")] }),
  drawingPage("p2", { title: "2", items: [box("b")], locked: true }),
  testPage(MARKDOWN, "m1", { title: "文書" }),
])
const ctxOf = (newId: () => string = sequence()) => ({
  catalog,
  controlCenter: NO_CONTROL_CENTER,
  lang: "en" as const,
  newId,
  now: "2026-01-01T00:00:00.000Z",
  today: "2026-01-01",
  actor: USER,
})
const act = (b: Book, page: string, id: string, args: unknown, newId?: () => string) =>
  perform({ book: b, page } as never, id as never, args as never, ctxOf(newId) as never)
const world = (...books: Book[]) => ({
  ...tablesOf(books),
  settings: {},
  annotations: {},
  records: {},
  counters: {},
})
const itemsOf = (b: Book, page: string) => (pageOf(b, page)?.items ?? []).map(i => i.id)

test("run はページだけを受け、返したページがブックの同じ所へ戻る。ほかのページと並びは変わらない", () => {
  const done = act(book, "p1", RETITLE, { item: "a", caption: "新しい" })
  if (!done.ok) throw new Error(done.reason)
  const next = done.next as Book
  expect(pageOf(next, "p1")?.items?.[0]).toMatchObject({ props: {}, blocks: blocksOf("a", "新しい") })
  expect(next.lineup[1]).toBe(book.lineup[1])
  expect(next.lineup[2]).toBe(book.lineup[2])
  // バインダの中のページも、同じ所へ戻る
  const bound = testBook("b2", "綴じ", [
    testBinder("f1", "綴じ", SLIDE, testPage(SLIDE, "q1"), testPage(SLIDE, "q2", { title: "2" })),
  ])
  const inBinder = act(bound, "q2", RENAME, { title: "新しい名前" })
  if (!inBinder.ok) throw new Error(inBinder.reason)
  expect(pagesOf(inBinder.next as Book).map(p => p.title)).toEqual(["ページ 1", "新しい名前"])
  expect(bindersOf(inBinder.next as Book).map(f => f.id)).toEqual(["f1"])
})

test("ブックに無いページは no-page、理由を言わない run と id の違うページを返したら、それを言う refused", () => {
  expect(act(book, "nope", ADD, {})).toMatchObject({ ok: false, reason: "no-page" })
  expect(act(book, "p1", SILENT, {})).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining(`${SILENT} refused it without saying why`),
  })
  expect(act(book, "p1", SWAP, {})).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining("the rule that an action on a page keeps its id"),
  })
})

test("使えるかは宛先のページのタイプで決まり、ロックは認可ステップがブックで止める", () => {
  // 文書のページには箱を置けない
  expect(act(book, "m1", ADD, {})).toEqual({ ok: false, reason: "not-allowed" })
  // ページのロック
  expect(act(book, "p2", ADD, {})).toEqual({ ok: false, reason: "denied", permission: LOCK })
  expect(act(book, "p2", RETITLE, { item: "b", caption: "x" })).toEqual({
    ok: false,
    reason: "denied",
    permission: LOCK,
  })
  // ブックのロック
  expect(act({ ...book, locked: true }, "p1", ADD, {})).toEqual({ ok: false, reason: "denied", permission: LOCK })
  // 引数が形に合わなければ bad-args（認可ステップが止めるなら、そちらが先）
  expect(act(book, "p1", RETITLE, { item: 1 })).toMatchObject({ ok: false, reason: "bad-args" })
  expect(act(book, "p2", RETITLE, { item: 1 })).toEqual({ ok: false, reason: "denied", permission: LOCK })
})

test("アクションデリゲートは、ページのタイプと付く先で使えるかを問い、認可ステップはかけずに run を行う。振った id の数を返す", () => {
  const ran = (b: Book, page: string, newId?: () => string) =>
    runAction(delegating as never, b, { page, action: ADD, args: {} }, { ...ctxOf(newId), naming: undefined as never })
  // 文書のページには箱を置けない
  expect(ran(book, "m1")).toEqual({ declined: "not-allowed" })
  // 無いページ
  expect(ran(book, "nope")).toEqual({ declined: "no-page" })
  // ロックしたページにも行う（認可ステップは、外のアクションの perform が 1 回かける）
  const done = ran(book, "p2", sequence())
  if (!done || "declined" in done) throw new Error("declined")
  expect(done.result).toMatchObject({ allowed: true, newIds: 1 })
  expect(pageOf(done.next as Book, "p2").items?.map(i => i.id)).toHaveLength(2)
  // 引数が形に合わない・ほかのレコードも変える物は断る。中の run には、レコードが対象のアクションだけが受ける物を渡さない
  const inner = (action: string, args: unknown) =>
    runAction(
      delegating as never,
      book,
      { page: "p1", action, args },
      {
        ...ctxOf(),
        naming: undefined as never,
        records: {},
        books: {},
        number: () => 1,
        permittedPages: ["p1"],
        received: { plugin: "x" } as never,
      },
    )
  expect(inner(RETITLE, { item: 1 })).toEqual({ declined: "bad-args" })
  expect(inner(OTHERS, {})).toEqual({ declined: expect.stringContaining("changes no other records") })
  // 理由を言わない run は、core が、名指した物を読むよう促す文を入れる
  expect(inner(SILENT, {})).toEqual({ declined: expect.stringContaining(`${SILENT} refused it without saying why`) })
  expect(inner(PEEK, {})).toMatchObject({ result: { inner: [] } })
  // 外の perform では、ロックを認可ステップが止める
  expect(performById(book, DELEGATING, { page: "p2" }, ctxOf() as never)).toEqual({
    ok: false,
    reason: "denied",
    permission: LOCK,
  })
})

test("ページが対象のアクションは、受けたページそのものにアクションデリゲートで行える（ブックの外のページも）。使えるかはそのページのタイプで問う", () => {
  const outside = (page: ItemPage, args: unknown) =>
    runAction(delegatingHere as never, { book: NOT_IN_BOOK, page: page.id, held: page, folders: [] }, args, {
      ...ctxOf(sequence()),
      naming: undefined as never,
    })
  const drawing = pageOf(book, "p1") as ItemPage
  const done = outside(drawing, { action: ADD, args: {} })
  if (!done || "declined" in done) throw new Error("declined")
  expect(done.result).toEqual({ allowed: true, newIds: 1 })
  expect((done.next as ItemPage).items).toHaveLength(2)
  // 文書のページには箱を置けない。ページが対象でないアクションは行えない
  expect(outside(pageOf(book, "m1") as ItemPage, { action: ADD, args: {} })).toEqual({ declined: "not-allowed" })
  expect(outside(drawing, { action: DELEGATING, args: { page: "p1" } })).toEqual({ declined: "unknown" })
  // ブックの中のページでも、同じページへ戻る
  const inBook = act(book, "p1", DELEGATING_HERE, {})
  if (!inBook.ok) throw new Error(inBook.reason)
  expect(itemsOf(inBook.next as Book, "p1")).toHaveLength(2)
})

test("run が振る id は、そのページの中の id と重ならない（重なる値を飛ばす。同じ値の並びなら同じ id）。ほかのページの id とは重なってよい", () => {
  // 1 つ目の値は p1 の箱の id、2 つ目は短い id にすると p1 の箱の id、3 つ目は p1 そのものの id と重なる。4 つ目は p2 の箱の id（ほかのページなので使える）
  const values = () => {
    const list = ["a", "a-", "p1", "b"]
    return () => list.shift() ?? "spare"
  }
  const first = act(book, "p1", ADD, {}, values())
  const again = act(book, "p1", ADD, {}, values())
  expect(first).toMatchObject({ ok: true, result: { id: "b" } })
  expect(again).toMatchObject({ ok: true, result: { id: "b" } })
  // run だけを行う口も同じ id を振る
  const ran = runAction(add as never, { book, page: "p1" }, {}, ctxOf(values()) as never)
  expect(ran).toMatchObject({ result: { id: "b" } })
})

test("performIn は宛先のページを持っているブックで行い、変わったページだけを返す。ゴミ箱のブックのページと、どのブックにも無いページは no-page。行う前の問いも同じ答え", () => {
  const other = testBook("b3", "別", [drawingPage("x1")])
  const done = performIn(world(book, other), ADD, {}, { page: "x1" }, ctxOf())
  if (!done.ok) throw new Error(done.reason)
  // 書くのは、変えたページ 1 枚だけ（ブックのフォルダも、ほかのページも書かない）
  expect(Object.keys(done.changes?.pages ?? {})).toEqual(["x1"])
  expect(done.changes?.folders).toEqual({})
  const after = bookOf(withChanges(world(book, other), done.changes ?? NO_CHANGES), "b3")
  expect(itemsOf(after as Book, "x1")).toEqual(["n1"])
  expect(permittedIn(world(book, other), ADD, {}, { page: "x1" }, ctxOf())).toEqual({ ok: true })
  // ゴミ箱の並びに入れたブック
  const bin = {
    folderRole: "trash",
    id: TRASH_ID,
    lineup: [{ kind: "book", id: "b3", trashed: "2026-01-01T00:00:00.000Z", from: [] }],
  } as const
  const binned = { ...world(book, other), folders: { ...world(book, other).folders, [TRASH_ID]: bin } }
  const cases = [binned, world(book)]
  for (const w of cases) {
    expect(performIn(w, ADD, {}, { page: "x1" }, ctxOf())).toMatchObject({ ok: false, reason: "no-page" })
    expect(permittedIn(w, ADD, {}, { page: "x1" }, ctxOf())).toMatchObject({ ok: false, reason: "no-page" })
  }
  expect(performIn(world(book), ADD, {}, undefined, ctxOf())).toMatchObject({ ok: false, reason: "no-page" })
  expect(permittedIn(world(book), ADD, {}, { page: "p2" }, ctxOf())).toEqual({
    ok: false,
    reason: "denied",
    permission: LOCK,
  })
})

test("ページが対象のアクションも、参加が確定していない AI（not-joined）には断る。ワークルームに入っている AI と利用者は行える", () => {
  const as = (actor: typeof USER) => ({ ...ctxOf(), actor })
  expect(permittedIn(world(book), ADD, {}, { page: "p1" }, as(USER))).toEqual({ ok: true })
  expect(permittedIn(world(book), ADD, {}, { page: "p1" }, as(AI))).toEqual({ ok: true })
  expect(permittedIn(world(book), ADD, {}, { page: "p1" }, as(AI_NOT_JOINED))).toEqual({
    ok: false,
    reason: "not-allowed",
    because: "not-joined",
  })
})

test("宛先 on の形が対象に合わなければ、何が違うかを言って断る", () => {
  const of = (target: string) => {
    const found = [...CORE_CATALOG.actions].find(([, def]) => (def as { target: string }).target === target)
    if (!found) throw new Error(target)
    return found[0]
  }
  const ticket = "@matomezu/taskboard:ticket"
  const cases: [string, unknown, object][] = [
    [
      of("library"),
      { page: "p1" },
      { reason: "refused", detail: "this action takes no on (its target is library): leave on out" },
    ],
    [
      of("settings"),
      { book: "b1" },
      { reason: "refused", detail: "this action takes no on (its target is settings): leave on out" },
    ],
    [
      of("book"),
      { page: "p1" },
      { reason: "no-book", detail: "this action (target: book) takes on.book, not on.page" },
    ],
    [ADD, { book: "b1" }, { reason: "no-page", detail: "this action (target: page) takes on.page, not on.book" }],
    [of("annotations"), { book: "b1" }, { reason: "no-page", detail: expect.stringContaining("not on.book") }],
    [
      of("annotations"),
      { record: "t1" },
      { reason: "refused", detail: "on.subject (the kind of the record) goes with on.record" },
    ],
    [
      of(ticket),
      { page: "p1" },
      {
        reason: "refused",
        detail: `this action (target: ${ticket}) takes on.record, or no on to make a new record; not on.page`,
      },
    ],
    [
      ADD,
      { record: "t1", subject: ticket },
      { reason: "refused", detail: "on.subject is only for an annotation action on a record" },
    ],
  ]
  for (const [id, on, want] of cases) {
    const tried = (r: unknown): unknown[] => [id, r]
    expect(tried(performIn(world(book), id, {}, on as never, ctxOf()))).toEqual([id, { ok: false, ...want }])
    expect(tried(permittedIn(world(book), id, {}, on as never, ctxOf()))).toEqual([id, { ok: false, ...want }])
  }
})
