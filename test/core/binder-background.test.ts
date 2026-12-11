// バインダ背景（バインダ背景を持つタイプのバインダが、並びの外に持つ同じタイプのページ 1 枚）: 足す・紙をそろえる・直せる・離れない・写すと id を振り直す
import { expect, test } from "bun:test"
import { AI, USER } from "../../web/src/core/actor"
import { binderBackgroundDeclined } from "../../web/src/core/binder-background"
import { binderHolds, findActionPage, findPage, NO_PAGE } from "../../web/src/core/book"
import { type AnyPermissionScope, scopeOf } from "../../web/src/core/def/permission-scope"
import { HOME_ID, type Library } from "../../web/src/core/folders"
import { bookOf } from "../../web/src/core/folders-books"
import { withChanges } from "../../web/src/core/folders-changes"
import { outsideBinderMetaIn } from "../../web/src/core/folders-tree"
import { binderAsksOf } from "../../web/src/core/perform-library"
import { performIn, type World } from "../../web/src/core/perform-world"
import type { AnyPage, BinderEntry, Book } from "../../web/src/core/schema/book"
import { editedPageId } from "../../web/src/core/stage"
import { SLIDE, testBinder, testBook, testPage } from "../lineup"
import { CORE_CATALOG, libraryWith, sequence } from "../support"

const base = (id: string) => `@matomezu/base:${id}`
const slide = (id: string) => testPage(SLIDE, id, { title: id }) as AnyPage
const ctx = () =>
  ({
    catalog: CORE_CATALOG,
    controlCenter: "@matomezu/control-center:control-center", // 書庫のアクションはコントロールセンターに付く
    lang: "en" as const,
    newId: sequence(),
    now: "2026-01-01T00:00:00.000Z",
    today: "2026-01-01",
    actor: USER,
  }) as unknown as Parameters<typeof performIn>[4]
const worldOf = (library: Library): World => ({ ...library, settings: {}, annotations: {}, records: {}, counters: {} })
// ブック b1 に、スライドのバインダ f1（中は s1・s2、バインダ背景は f1-bg）を置いた世界
const world = () =>
  worldOf(libraryWith([testBook("b1", "B", [testBinder("f1", "束", SLIDE, slide("s1"), slide("s2"))])]))
const binderAfter = (w: World, done: ReturnType<typeof performIn>) =>
  (
    bookOf(
      withChanges(w, done.ok ? (done.changes ?? { pages: {}, folders: {} }) : { pages: {}, folders: {} }),
      "b1",
    ) as Book
  ).lineup[0] as BinderEntry

test("バインダ背景のページは、並びのページとしては引かれず（開く・出す・指す所）、ページが対象のアクションでは直せる", () => {
  const book = testBook("b1", "B", [testBinder("f1", "束", SLIDE, slide("s1"))])
  expect(findPage(book, "f1-bg")).toBe(NO_PAGE)
  expect(findActionPage(book, "f1-bg")).not.toBe(NO_PAGE)
  const w = world()
  const done = performIn(
    w,
    "@matomezu/slide:slide-place",
    { item: "@matomezu/slide:slide-ellipse", at: { x: 0, y: 0 }, w: 40, h: 40 },
    { page: "f1-bg" },
    ctx(),
  )
  expect(done.ok).toBe(true)
  const after = binderAfter(w, done)
  expect((after.background as { slide?: unknown[] }).slide).toHaveLength(1)
  expect(after.lineup.map(p => p.id)).toEqual(["s1", "s2"])
})

test("バインダ背景のページだけを動かす・ゴミ箱に入れるのは断る。バインダごとなら一緒にゴミ箱へ入る", () => {
  // 書庫ホームの直下（ブックの外）のバインダ n1
  const w = worldOf(libraryWith([], [testBinder("n1", "束", SLIDE, slide("s1"))]))
  expect(performIn(w, base("entry-move"), { entry: "n1-bg", into: HOME_ID }, undefined, ctx())).toMatchObject({
    ok: false,
  })
  expect(performIn(w, base("entry-trash"), { entry: "n1-bg" }, undefined, ctx())).toMatchObject({ ok: false })
  const binned = performIn(w, base("entry-trash"), { entry: "n1" }, undefined, ctx())
  expect(binned).toMatchObject({ ok: true })
  const after = withChanges(w, binned.ok ? (binned.changes ?? { pages: {}, folders: {} }) : { pages: {}, folders: {} })
  expect(after.folders.n1).toMatchObject({ background: { kind: "page", id: "n1-bg" } })
  expect(after.pages["n1-bg"]).toBeDefined()
})

test("バインダを写すと、バインダ背景のページも中身ごと新しい id で写る", () => {
  const w = world()
  const placed = performIn(
    w,
    "@matomezu/slide:slide-place",
    { item: "@matomezu/slide:slide-ellipse", at: { x: 0, y: 0 }, w: 40, h: 40 },
    { page: "f1-bg" },
    ctx(),
  )
  const w2 = worldOf(
    withChanges(w, placed.ok ? (placed.changes ?? { pages: {}, folders: {} }) : { pages: {}, folders: {} }),
  )
  const done = performIn(w2, base("binder-duplicate"), { binder: "f1" }, { book: "b1" }, ctx())
  expect(done.ok).toBe(true)
  const book = bookOf(
    withChanges(w2, done.ok ? (done.changes ?? { pages: {}, folders: {} }) : { pages: {}, folders: {} }),
    "b1",
  ) as Book
  const [was, copy] = book.lineup as BinderEntry[]
  expect(copy?.background?.id).not.toBe(was?.background?.id)
  const shapes = (p: AnyPage | undefined) => (p as { slide?: { id: string }[] } | undefined)?.slide ?? []
  expect(shapes(copy?.background)).toHaveLength(1)
  expect(shapes(copy?.background)[0]?.id).not.toBe(shapes(was?.background)[0]?.id)
})

test("アクションの結果で、バインダ背景のページがバインダから離れる・並びに入る・隠れるなら断る（core の確かめ）", () => {
  const was = testBook("b1", "B", [testBinder("f1", "束", SLIDE, slide("s1"))])
  const binder = was.lineup[0] as BinderEntry
  const background = binder.background as AnyPage
  const swapped = { ...was, lineup: [{ ...binder, background: { ...background, id: "other" } }] }
  expect(binderBackgroundDeclined("book", was, swapped)).toContain("stays with that binder")
  const listed = { ...was, lineup: [{ ...binder, lineup: [...binder.lineup, background] }] }
  expect(binderBackgroundDeclined("book", was, listed)).toContain("no lineup holds it")
  const hidden = { ...was, lineup: [{ ...binder, background: { ...background, hidden: true } }] }
  expect(binderBackgroundDeclined("book", was, hidden as never)).toContain("cannot be hidden")
  // バインダごと消すのはよい
  expect(binderBackgroundDeclined("book", was, { ...was, lineup: [] })).toBeUndefined()
})

test("ページが対象のアクションで並びのページの紙を変えると、バインダ背景の紙も付いて来る。バインダ背景の紙だけは変わらない", () => {
  const w = worldOf(libraryWith([testBook("b1", "B", [testBinder("f1", "束", SLIDE, slide("s1"))])]))
  const turned = performIn(w, base("page-update"), { orientation: "portrait" }, { page: "s1" }, ctx())
  expect(turned.ok).toBe(true)
  expect(binderAfter(w, turned).background).toMatchObject({ orientation: "portrait" })
  const alone = performIn(w, base("page-update"), { orientation: "portrait" }, { page: "f1-bg" }, ctx())
  if (alone.ok) expect(binderAfter(w, alone).background).toMatchObject({ orientation: "landscape" })
})

test("バインダ背景の無いバインダは、ページが対象のアクションのあとに、並びの最初のページの紙の空のバインダ背景を持つ", () => {
  const { background: _, ...bare } = testBinder("f1", "束", SLIDE, slide("s1"))
  const w = worldOf(libraryWith([testBook("b1", "B", [bare])]))
  const done = performIn(w, base("page-update"), { title: "x" }, { page: "s1" }, ctx())
  expect(done.ok).toBe(true)
  expect(binderAfter(w, done).background).toMatchObject({
    type: SLIDE,
    paper: "@matomezu/base:a4",
    orientation: "landscape",
  })
})

test("バインダ背景は、バインダ背景を持つタイプの、同じタイプで設定を持たないページだけ（binderHolds）", () => {
  const binder = testBinder("f1", "束", SLIDE, slide("s1"))
  const background = binder.background as AnyPage
  expect(binderHolds(CORE_CATALOG, binder)).toBe(true)
  expect(binderHolds(CORE_CATALOG, { ...binder, background: { ...background, settings: {} } as AnyPage })).toBe(false)
  expect(
    binderHolds(CORE_CATALOG, {
      ...binder,
      background: { ...background, type: "@matomezu/drawing:drawing" } as AnyPage,
    }),
  ).toBe(false)
})

test("ステージが直しているページは、バインダ背景を直している間だけバインダ背景のページ（editedPageId）", () => {
  const w = world()
  const opened = { kind: "page", page: "s2", outermost: { kind: "book", id: "b1" } } as never
  expect(editedPageId({ opened, edits: "items" }, w.folders)).toBe("s2")
  expect(editedPageId({ opened, edits: "binder-background" }, w.folders)).toBe("f1-bg")
})

test("バインダ背景のページには、アノテーションを付けられず、AI はページが対象のアクションで直せない", () => {
  const w = world()
  const noted = performIn(
    w,
    base("note-add"),
    { workroom: "r1", anchors: ["f1-bg"], text: "見て" },
    { page: "f1-bg" },
    ctx(),
  )
  expect(noted.ok).toBe(false)
  const place = { item: "@matomezu/slide:slide-ellipse", at: { x: 0, y: 0 }, w: 40, h: 40 }
  const byAi = performIn(w, "@matomezu/slide:slide-place", place, { page: "f1-bg" }, { ...ctx(), actor: AI })
  expect(byAi.ok).toBe(false)
  expect(performIn(w, "@matomezu/slide:slide-place", place, { page: "s1" }, { ...ctx(), actor: AI }).ok).toBe(true)
})

const SET = "@matomezu/slide:binder-background-set"
const PLACE = "@matomezu/slide:slide-place"
const backgroundSlide = (w: World, done: ReturnType<typeof performIn>) =>
  ((binderAfter(w, done).background as { slide?: { id: string }[] }).slide ?? []) as {
    id: string
    item: string
    x: number
  }[]
// 世界 w の f1 のバインダ背景の形
const bgShapes = (w: World) => (w.pages["f1-bg"] as unknown as { slide: { id: string; x: number }[] }).slide
// world の f1 のバインダ背景に、模様（最背面に入る形）と丸と文字枠を置いた世界
function placed(): World {
  let w = world()
  for (const args of [
    { item: "@matomezu/slide:slide-ellipse", at: { x: 10, y: 10 }, w: 40, h: 40 },
    { item: "@matomezu/slide:slide-pattern", at: { x: 0, y: 0 }, w: 200, h: 100 },
    { item: "@matomezu/slide:slide-text", at: { x: 60, y: 10 }, props: { text: "題" } },
  ]) {
    const done = performIn(w, PLACE, args, { page: "f1-bg" }, ctx())
    if (!done.ok) throw new Error("place")
    w = { ...w, ...withChanges(w, done.changes ?? { pages: {}, folders: {} }) }
  }
  return w
}

test("バインダ背景を読んだ形をそのまま返すと、何も変わらない", () => {
  const w = placed()
  const before = bgShapes(w)
  expect(before).toHaveLength(3)
  const done = performIn(w, SET, { binder: "f1", shapes: before }, { book: "b1" }, { ...ctx(), actor: AI })
  expect(done.ok).toBe(true)
  expect(backgroundSlide(w, done)).toEqual(before as never)
})

test("バインダ背景を丸ごと入れ替える: id を書いた形は保ち、書かない形は新しく置き、並びに無い形は消える。空なら全部消える", () => {
  const w = placed()
  const [pattern, ellipse] = bgShapes(w) as [{ id: string; x: number }, { id: string; x: number }]
  const moved = { ...ellipse, x: 99 }
  const { id: _id, ...fresh } = ellipse
  const done = performIn(w, SET, { binder: "f1", shapes: [moved, fresh] }, { book: "b1" }, ctx())
  expect(done.ok).toBe(true)
  const after = backgroundSlide(w, done)
  expect(after).toHaveLength(2)
  expect(after[0]).toMatchObject({ id: ellipse.id, x: 99 })
  expect(after.map(s => s.id)).not.toContain(pattern.id)
  expect(new Set(after.map(s => s.id)).size).toBe(2)
  const cleared = performIn(w, SET, { binder: "f1", shapes: [] }, { book: "b1" }, ctx())
  expect(backgroundSlide(w, cleared)).toEqual([])
})

test("バインダ背景の入れ替えは、今の形に無い id・重なる id・無いバインダを断る", () => {
  const w = placed()
  const [, ellipse] = bgShapes(w)
  const on = { book: "b1" }
  expect(performIn(w, SET, { binder: "f1", shapes: [{ ...ellipse, id: "zz" }] }, on, ctx()).ok).toBe(false)
  expect(performIn(w, SET, { binder: "f1", shapes: [ellipse, ellipse] }, on, ctx()).ok).toBe(false)
  expect(performIn(w, SET, { binder: "no", shapes: [] }, on, ctx()).ok).toBe(false)
})

test("ブックの外のバインダのバインダ背景も入れ替えられる", () => {
  const w = worldOf(libraryWith([], [testBinder("n1", "束", SLIDE, slide("s1"))]))
  const shape = { x: 0, y: 0, item: "@matomezu/slide:slide-ellipse", w: 40, h: 40, props: {} }
  const done = performIn(w, SET, { binder: "n1", shapes: [shape] }, { book: "n1" }, ctx())
  expect(done.ok).toBe(true)
  const after = withChanges(w, done.ok ? (done.changes ?? { pages: {}, folders: {} }) : { pages: {}, folders: {} })
  expect((after.pages["n1-bg"] as { slide?: unknown[] }).slide).toHaveLength(1)
})

test("ブックの外のバインダでも、バインダ背景のページにアノテーションを付けられず、AI はページが対象のアクションで直せない", () => {
  const w = worldOf(libraryWith([], [testBinder("n1", "束", SLIDE, slide("s1"))]))
  const noted = performIn(
    w,
    base("note-add"),
    { workroom: "r1", anchors: ["n1-bg"], text: "見て" },
    { page: "n1-bg" },
    ctx(),
  )
  expect(noted.ok).toBe(false)
  const place = { item: "@matomezu/slide:slide-ellipse", at: { x: 0, y: 0 }, w: 40, h: 40 }
  expect(performIn(w, PLACE, place, { page: "n1-bg" }, { ...ctx(), actor: AI }).ok).toBe(false)
  expect(performIn(w, PLACE, place, { page: "n1-bg" }, ctx()).ok).toBe(true)
  expect(performIn(w, PLACE, place, { page: "s1" }, { ...ctx(), actor: AI }).ok).toBe(true)
})

test("バインダ背景の入れ替えは、バインダ背景のページで問う（ブックの外のバインダも、そのページそのもので問う）", () => {
  const def = CORE_CATALOG.actions.get(SET)
  const scope = def?.permissionScope as AnyPermissionScope
  const book = bookOf(world(), "b1") as Book
  expect(scopeOf(scope, { binder: "f1", shapes: [] }, book)).toEqual({ page: "f1-bg" })
  expect(scopeOf(scope, { binder: "no", shapes: [] }, book)).toEqual({})
  const w = worldOf(libraryWith([], [testBinder("n1", "束", SLIDE, slide("s1"))]))
  const binder = outsideBinderMetaIn(w, "n1")
  if (!binder) throw new Error("n1")
  const where = scopeOf(scope, { binder: "n1", shapes: [] }, { lineup: [binder] })
  expect(binderAsksOf(CORE_CATALOG, binder, [], where).map(a => a.page.id)).toEqual(["n1-bg"])
})
