// 隠しページ（ページメタの hidden）の、base の道: 書庫の並びと検索・書庫の画面のドラッグ・画面の履歴の戻し・ワーカーブックにいつも置くページ
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { lineupWithoutHiddenOf } from "../../../web/src/core/book"
import { BORN_HIDDEN } from "../../../web/src/core/def/page-type"
import { HOME_ID } from "../../../web/src/core/folders"
import { libraryWithoutHiddenOf } from "../../../web/src/core/hidden-library"
import { performIn } from "../../../web/src/core/perform-world"
import type { StageLineup } from "../../../web/src/core/schema/book"
import { BUILTIN } from "../../../web/src/plugins"
import { patchesToward, restoredLibrary } from "../../../web/src/plugins/base/history/restore"
import { indexBefore } from "../../../web/src/plugins/base/library/drop"
import { foundRowsOf } from "../../../web/src/plugins/base/library/search"
import { NOTHING_SHOWN } from "../../../web/src/plugins/base/library/shown-rows"
import { WORKROOM_NOTE } from "../../../web/src/plugins/page-types/workroom-note/note"
import { yardCtx, yardWorld } from "../../backyard"
import { applied, base, book, ctxOf, library, slide, worldOf } from "../../hidden-pages"
import { DRAWING, drawingPage, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { CORE_CATALOG, libraryWith, NAMING, newStore } from "../../support"

test("書庫の並びと検索は、隠しページを出さない（画面は、隠しページを除いた書庫 libraryWithoutHiddenOf を受ける）", () => {
  const shown = libraryWithoutHiddenOf(library())
  expect(foundRowsOf(shown, "秘密", NAMING, NOTHING_SHOWN).map(r => r.title)).toEqual([])
  expect(foundRowsOf(shown, "前", NAMING, NOTHING_SHOWN).map(r => r.title)).toEqual(["前"])
  expect(lineupWithoutHiddenOf(book).lineup.map(e => e.id)).toEqual(["p1", "p3"])
})

test("書庫の画面のドラッグは、見せる並びで数えた index を entry-move に渡し、隠しページの隣でもずれない", () => {
  // 書庫ホーム: o1・x1（隠しページ）・o2・o3。o3 を o1 の後ろ（見せる並びの次の行 o2 の前）へ落とす
  const raw = libraryWith(
    [],
    ["o1", "x1", "o2", "o3"].map(id => drawingPage(id, { title: id, ...(id === "x1" ? { hidden: true } : {}) })),
  )
  const index = indexBefore(CORE_CATALOG, libraryWithoutHiddenOf(raw), HOME_ID, "o3", "o2")
  const world = worldOf(raw)
  const after = applied(
    world,
    performIn(world, base("entry-move"), { entry: "o3", into: HOME_ID, index }, undefined, ctxOf()),
  )
  expect(after.folders[HOME_ID]!.lineup.map(e => e.id)).toEqual(["o1", "x1", "o3", "o2"])
})

test("画面の履歴の戻しは、隠しページにする・戻すを戻さない（ほかの所は戻す）", () => {
  const patches = {
    pages: { p2: { fields: { hidden: { set: undefined, was: true }, title: { set: "前の名", was: "秘密" } } } },
    folders: {},
  }
  const done = restoredLibrary(library(), [{ kind: "book", id: "b1" }], patches)
  if (done === "unchanged" || "declined" in done) throw new Error(String(done))
  expect(done.pages.p2).toMatchObject({ hidden: true, title: "前の名" })
  const only = { pages: { x1: { fields: { hidden: { absent: true as const, was: true } } } }, folders: {} }
  expect(restoredLibrary(library(), [{ kind: "page", id: "x1" }], only)).not.toMatchObject({ pages: expect.anything() })
})

test("画面の履歴の戻しで、隠しページの中身を戻す段は断る（core の決まり）", () => {
  const world = worldOf(library())
  const revert = (items: unknown) =>
    performIn(
      world,
      base("history-revert"),
      {
        outermosts: [{ kind: "book", id: "b1" }],
        pages: { p2: { fields: { items: { set: items, was: (library().pages.p2 as { items?: unknown }).items } } } },
        folders: {},
      },
      undefined,
      ctxOf(),
    )
  const item = { id: "i1", type: "@matomezu/drawing:rect", x: 0, y: 0, w: 10, h: 10 }
  expect(revert([item])).toMatchObject({ ok: false, detail: expect.stringContaining("is a hidden page") })
})

const idsOf = (holder: StageLineup | undefined): unknown[] =>
  (holder?.lineup ?? []).map(e => (e.kind === "binder" ? [e.id, e.lineup.map(p => p.id)] : e.id))

test("隠しページを入れたバインダを消して戻すと、隠しページも隠しページのまま戻る。やり直すと一緒に消える", async () => {
  const binder = testBinder("n1", "束", SLIDE, slide("s1"), slide("s2", { hidden: true }), slide("s3"))
  // スライドのタイプが hideable を名乗る台帳で
  const plugins = BUILTIN.map(p =>
    "pageTypes" in p && Array.isArray(p.pageTypes)
      ? { ...p, pageTypes: p.pageTypes.map(t => (t.id === SLIDE ? { ...t, hideable: true } : t)) }
      : p,
  )
  const store = newStore({ books: [testBook("b1", "ブック", [binder, drawingPage("q1")])], plugins } as never)
  const perform = store.actions.perform as (id: string, args: unknown, on?: unknown) => { ok: boolean }
  expect(perform(base("binder-remove"), { binder: "n1" }, { book: "b1" }).ok).toBe(true)
  await Promise.resolve()
  const step = store.state.getState().history.b1?.undo.at(-1)
  if (!step) throw new Error("no step")
  const undone = perform(base("history-revert"), {
    outermosts: step.outermosts.map(id => ({ kind: "book" as const, id })),
    pages: patchesToward(step.pages, "before"),
    folders: patchesToward(step.folders, "before"),
  })
  expect(undone).toMatchObject({ ok: true })
  expect(idsOf(store.state.getState().books.b1)).toEqual([["n1", ["s1", "s2", "s3"]], "q1"])
  expect(store.state.getState().pages.s2).toMatchObject({ hidden: true })
  store.actions.moveHistory("b1", "undo")
  const redo = store.state.getState().history.b1?.redo.at(-1)
  if (!redo) throw new Error("no redo step")
  const redone = perform(base("history-revert"), {
    outermosts: redo.outermosts.map(id => ({ kind: "book" as const, id })),
    pages: patchesToward(redo.pages, "after"),
    folders: patchesToward(redo.folders, "after"),
  })
  expect(redone).toMatchObject({ ok: true })
  expect([idsOf(store.state.getState().books.b1), "s2" in store.state.getState().pages]).toEqual([["q1"], false])
})

// 図面のタイプが隠しページで生まれる台帳で、ブック b1（図面 q1）を持つ窓と、画面の履歴の段 1 つを戻す・やり直す口
function bornStore() {
  const plugins = BUILTIN.map(p =>
    "pageTypes" in p && Array.isArray(p.pageTypes)
      ? { ...p, pageTypes: p.pageTypes.map(t => (t.id === DRAWING ? { ...t, hideable: BORN_HIDDEN } : t)) }
      : p,
  )
  const store = newStore({ books: [testBook("b1", "ブック", [drawingPage("q1")])], plugins } as never)
  const perform = store.actions.perform as (id: string, args: unknown, on?: unknown) => { ok: boolean }
  const revert = (toward: "before" | "after") => {
    const at = store.state.getState().history.b1
    const step = toward === "before" ? at?.undo.at(-1) : at?.redo.at(-1)
    if (!step) throw new Error("no step")
    const done = perform(base("history-revert"), {
      outermosts: step.outermosts.map(id => ({ kind: "book" as const, id })),
      pages: patchesToward(step.pages, toward),
      folders: patchesToward(step.folders, toward),
    })
    if (toward === "before") store.actions.moveHistory("b1", "undo")
    return done
  }
  return { store, perform, revert }
}

test("隠しページで生まれたページは、作った段を元に戻すと消え、やり直すと隠しページのまま戻る", async () => {
  const { store, perform, revert } = bornStore()
  expect(perform(base("page-add"), { type: DRAWING, title: "新" }, { book: "b1" }).ok).toBe(true)
  await Promise.resolve()
  const made = Object.keys(store.state.getState().pages).filter(id => id !== "q1")
  expect(made.map(id => store.state.getState().pages[id])).toEqual([expect.objectContaining({ hidden: true })])
  expect(revert("before")).toMatchObject({ ok: true })
  expect(made[0]! in store.state.getState().pages).toBe(false)
  expect(revert("after")).toMatchObject({ ok: true })
  expect(store.state.getState().pages[made[0]!]).toMatchObject({ hidden: true })
})

test("隠しページで生まれるタイプの見えるページを消して元に戻すと、同じ id の見えるページで戻る（隠し直さない）", async () => {
  const { store, perform, revert } = bornStore()
  expect(perform(base("page-add"), { type: DRAWING, title: "二" }, { book: "b1" }).ok).toBe(true)
  await Promise.resolve()
  expect(perform(base("page-remove"), { page: "q1" }, { book: "b1" }).ok).toBe(true)
  await Promise.resolve()
  expect("q1" in store.state.getState().pages).toBe(false)
  expect(revert("before")).toMatchObject({ ok: true })
  expect(store.state.getState().pages.q1).toBeDefined()
  expect(store.state.getState().pages.q1).not.toHaveProperty("hidden")
})

test("ワーカーブックにいつも置くページ（workroomPages）は、隠しページも在ると数え、2 枚目を足さない", () => {
  const world = yardWorld()
  const note = (id: string, which: string, hidden: boolean) =>
    testPage(WORKROOM_NOTE.id as never, id, { title: which, which, ...(hidden ? { hidden: true } : {}) } as never)
  const b1 = world.folders.b1!
  const pages = { ...world.pages, w1: note("w1", "workroom", true), w2: note("w2", "operations", false) }
  const folders = {
    ...world.folders,
    b1: { ...b1, lineup: [{ kind: "page", id: "w1" }, { kind: "page", id: "w2" }, ...b1.lineup] } as never,
  }
  const before = { ...world, pages, folders }
  const done = performIn(
    before,
    "@matomezu/base:worker-page-add",
    { type: "@matomezu/drawing:drawing", title: "メモ", workroom: "r1" },
    undefined,
    yardCtx(USER) as never,
  )
  const after = applied(before, done)
  const notes = after.folders.b1!.lineup.filter(
    e => (after.pages[e.id] as { type?: string })?.type === WORKROOM_NOTE.id,
  )
  expect(notes.map(e => e.id)).toEqual(["w1", "w2"])
})
