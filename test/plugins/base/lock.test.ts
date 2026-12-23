// ロック: ロック中のブック・ページは利用者も AI も変えられない（認可ステップ lock が止める）。外せるのは利用者だけ

import { expect, test } from "bun:test"
import { type Actor, AI, PAIRED_HOST, USER } from "../../../web/src/core/actor"
import { pagesOf } from "../../../web/src/core/book"
import type { MessageKey } from "../../../web/src/core/catalog"
import { changesOf } from "../../../web/src/core/changes"
import { withChanges } from "../../../web/src/core/folders-changes"
import { foldersOverIn } from "../../../web/src/core/folders-tree"
import { type PerformedIn, performIn } from "../../../web/src/core/perform-world"
import type { Book } from "../../../web/src/core/schema/book"
import { NO_PLACING } from "../../../web/src/core/stage"
import { screenOf } from "../../../web/src/core/window"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { refusalMessage, refusalToast } from "../../../web/src/plugins/base"
import { TICKETS_HISTORY } from "../../../web/src/plugins/base/library/backyards"
import { LOCK } from "../../../web/src/plugins/base/lock"
import { addPageIn } from "../../../web/src/plugins/base/pages/add-page"
import { canPlace } from "../../../web/src/plugins/base/toolbox/toolbox"
import type { CommandId } from "../../../web/src/store/commands"
import { isEnabled } from "../../../web/src/store/commands"
import { roomKey, yardCtx, yardWorld } from "../../backyard"
import { DRAWING, drawingPage, SLIDE, testBinder, testBook } from "../../lineup"
import { CORE_CATALOG, newStore } from "../../support"

type Drawing = Book

test("ロック中のブックは変えられず（認可ステップ lock が止める）、外せば変えられる。locked は title の次に並ぶ", () => {
  const { state, actions } = newStore()
  const book = () => state.getState().books.b1 as Drawing
  expect(actions.perform("@matomezu/base:book-lock", {}, { book: "b1" }).ok).toBe(true)
  expect(Object.keys(book()).slice(0, 4)).toEqual(["id", "title", "locked", "lineup"])
  expect(actions.perform("@matomezu/base:book-lock", {}, { book: "b1" }).ok).toBe(false)
  expect(actions.perform("@matomezu/base:book-update", { title: "x" }, { book: "b1" })).toEqual({
    ok: false,
    reason: "denied",
    permission: "@matomezu/base:lock",
  })
  expect(actions.perform("@matomezu/base:book-unlock", {}, { book: "b1" }).ok).toBe(true)
  expect("locked" in book()).toBe(false)
  expect(actions.perform("@matomezu/base:book-update", { title: "x" }, { book: "b1" }).ok).toBe(true)
})

test("ロック中のページは変えられず消せない。ほかのページは変えられる", () => {
  const store = newStore()
  const { state, actions } = store
  const book = () => state.getState().books.b1 as Drawing
  addPageIn(store, "s1", { type: "@matomezu/drawing:drawing", title: "ページ 2" })
  const [first, second] = pagesOf(book()).map(p => p.id) as [string, string]
  expect(actions.perform("@matomezu/base:page-lock", {}, { page: first }).ok).toBe(true)
  expect(pagesOf(book())[0]?.locked).toBe(true)
  const denied = (done: unknown) =>
    expect(done).toEqual({ ok: false, reason: "denied", permission: "@matomezu/base:lock" })
  denied(actions.perform("@matomezu/base:page-update", { title: "x" }, { page: first }))
  denied(actions.perform("@matomezu/base:page-remove", { page: first }, { book: "b1" }))
  expect(actions.perform("@matomezu/base:page-update", { title: "y" }, { page: second }).ok).toBe(true)
  expect(actions.perform("@matomezu/base:page-unlock", {}, { page: first }).ok).toBe(true)
  expect(actions.perform("@matomezu/base:page-remove", { page: first }, { book: "b1" }).ok).toBe(true)
})

test("AI とペアリングしたホストはロックを掛けられるが外せない（userOnly のアクションは断る）", () => {
  const { state } = newStore()
  const ctx = (actor: Actor = USER) => ({
    catalog: CORE_CATALOG,
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "en" as const,
    newId: () => "n",
    now: "2026-10-29T00:00:00.000Z",
    today: "2026-10-29",
    actor,
  })
  let world = {
    pages: state.getState().pages,
    folders: state.getState().folders,
    settings: state.getState().settings,
    annotations: {},
    participants: [],
    records: {},
    counters: {},
  }
  // ステージの book-lock・book-unlock と、書庫の entry-lock・entry-unlock は、同じ結果になる
  for (const [lock, unlock, args, on] of [
    ["book-lock", "book-unlock", {}, { book: "b1" }],
    ["entry-lock", "entry-unlock", { entry: "b1" }, undefined],
  ] as const) {
    const run = (id: string, actor?: Actor): PerformedIn => {
      const done = performIn(world, `@matomezu/base:${id}`, args, on, ctx(actor))
      if (done.ok && done.changes) world = { ...world, ...withChanges(world, done.changes) }
      return done
    }
    expect(run(lock, AI).ok).toBe(true)
    expect(run(unlock, AI)).toEqual({ ok: false, reason: "not-allowed" })
    expect(run(unlock, PAIRED_HOST)).toEqual({ ok: false, reason: "not-allowed" })
    expect(run(unlock).ok).toBe(true)
  }
})

test("書庫の entry-lock・entry-unlock: ブックとページ（ブックの中・外）に掛け外しする。そうなっていれば断り、フォルダとバインダは断る", () => {
  const { state, actions } = newStore()
  const perform = actions.perform as (id: string, args: unknown, on?: unknown) => { ok: boolean }
  const lock = (entry: string) => perform("@matomezu/base:entry-lock", { entry })
  const unlock = (entry: string) => perform("@matomezu/base:entry-unlock", { entry })
  const book = () => state.getState().books.b1 as Drawing
  expect(lock("b1").ok).toBe(true)
  expect(Object.keys(book()).slice(0, 4)).toEqual(["id", "title", "locked", "lineup"])
  expect(lock("b1").ok).toBe(false)
  expect(perform("@matomezu/base:book-update", { title: "x" }, { book: "b1" })).toMatchObject({
    ok: false,
    permission: "@matomezu/base:lock",
  })
  expect(unlock("b1").ok).toBe(true)
  expect(unlock("b1").ok).toBe(false)
  const first = pagesOf(book())[0]!.id
  expect(lock(first).ok).toBe(true)
  expect(pagesOf(book())[0]?.locked).toBe(true)
  expect(perform("@matomezu/base:page-update", { title: "x" }, { page: first })).toMatchObject({
    ok: false,
    permission: "@matomezu/base:lock",
  })
  expect(unlock(first).ok).toBe(true)
  expect(pagesOf(book())[0]?.locked).toBeUndefined()
  // ブックの外のページ
  const made = perform("@matomezu/base:page-create", { folder: "library-home", type: DRAWING }) as {
    ok: boolean
    result?: { page: string }
  }
  const outside = made.result!.page
  expect(lock(outside).ok).toBe(true)
  expect(state.getState().pages[outside]?.locked).toBe(true)
  expect(unlock(outside).ok).toBe(true)
  const folder = (
    perform("@matomezu/base:folder-create", { title: "あ", into: "library-home" }) as {
      ok: boolean
      result?: { folder: string }
    }
  ).result!.folder
  expect(lock(folder).ok).toBe(false)
})

test("ロック中のブックの中のページは、書庫の entry-lock・entry-unlock も行う前に止める（押せるのに断られる行を出さない）", () => {
  const { actions } = newStore()
  const perform = actions.perform as (id: string, args: unknown, on?: unknown) => unknown
  expect(perform("@matomezu/base:book-lock", {}, { book: "b2" })).toMatchObject({ ok: true })
  const book = testBook("b2", "b", [drawingPage("b2-p1")], { locked: true })
  const asked = (action: string) =>
    LOCK.denies({
      kind: "folder",
      action: CORE_CATALOG.actions.get(action)!,
      folder: book,
      where: { entries: ["b2-p1"], entriesChange: "lock" },
      actor: USER,
    })
  expect(asked("@matomezu/base:entry-lock")).toBe(true)
  expect(asked("@matomezu/base:entry-unlock")).toBe(true)
  // ブック自身の掛け外しは止めない
  const self = (action: string) =>
    LOCK.denies({ kind: "folder", action: CORE_CATALOG.actions.get(action)!, folder: book, where: {}, actor: USER })
  expect(self("@matomezu/base:entry-unlock")).toBe(false)
  expect(perform("@matomezu/base:entry-lock", { entry: "b2-p1" })).toMatchObject({
    ok: false,
    permission: "@matomezu/base:lock",
  })
})

test("変える所を言わないアクションは、行う前にはページのロックで止めず、行った後の変化で止める", () => {
  const page = drawingPage("p1", { title: "1", locked: true })
  const before = testBook("b1", "b", [page])
  const action = CORE_CATALOG.actions.get("@matomezu/base:page-update")!
  expect(LOCK.denies({ kind: "folder", action, folder: before, actor: USER })).toBe(false)
  expect(LOCK.denies({ kind: "page", action, page, folders: foldersOverIn(before, "p1"), actor: USER })).toBe(true)
  const after = { ...before, lineup: [{ ...page, title: "x" }] }
  expect(
    LOCK.keeps!({
      kind: "folder",
      action,
      before,
      after,
      changes: changesOf(before, after),
      backyardEntry: {},
      actor: USER,
    }),
  ).toBe(false)
  // ロックの印を外せるのは、利用者の、掛け外しのアクションだけ
  const unlocked = { ...before, lineup: [drawingPage("p1", { title: "1" })] }
  const unlock = CORE_CATALOG.actions.get("@matomezu/base:page-unlock")!
  const kept = (by: typeof action, actor: Actor) =>
    LOCK.keeps!({
      kind: "folder",
      action: by,
      before,
      after: unlocked,
      changes: changesOf(before, unlocked),
      backyardEntry: {},
      actor,
    })
  expect(kept(unlock, USER)).toBe(true)
  expect(kept(unlock, AI)).toBe(false)
  expect(kept(unlock, PAIRED_HOST)).toBe(false)
  expect(kept(action, USER)).toBe(false)
})

test("ページで問う問い: ロック中のページは、そのページのロックの掛け外しのほかを止める。ほかのページは止めない", () => {
  const page = drawingPage("p1", { locked: true })
  const book = testBook("b1", "b", [page, drawingPage("p2", { title: "2" })])
  const ask = (action: string, id: string) =>
    LOCK.denies({
      kind: "page",
      action: CORE_CATALOG.actions.get(action)!,
      page: pagesOf(book).find(p => p.id === id)!,
      folders: foldersOverIn(book, id),
      actor: USER,
    })
  expect(ask("@matomezu/paper:item-place", "p1")).toBe(true)
  expect(ask("@matomezu/base:page-unlock", "p1")).toBe(false)
  expect(ask("@matomezu/paper:item-place", "p2")).toBe(false)
  // アノテーションは図の中身ではないので、ロック中のページでも止めない
  expect(ask("@matomezu/base:note-add", "p1")).toBe(false)
})

test("ページで問う問い: ロック中のブックの中のページは、バインダの中でも、ページのロックの掛け外しも止める", () => {
  const book = testBook("b1", "b", [drawingPage("p1"), testBinder("f1", "束", DRAWING, drawingPage("s1"))], {
    locked: true,
  })
  const ask = (action: string, id: string) =>
    LOCK.denies({
      kind: "page",
      action: CORE_CATALOG.actions.get(action)!,
      page: pagesOf(book).find(p => p.id === id)!,
      folders: foldersOverIn(book, id),
      actor: USER,
    })
  expect(ask("@matomezu/paper:item-place", "p1")).toBe(true)
  expect(ask("@matomezu/paper:item-place", "s1")).toBe(true)
  expect(ask("@matomezu/base:page-lock", "s1")).toBe(true)
})

test("ロック中は、行うアクションをどれも認可ステップに止められるコマンドを押せない。基本設定のダイアログはロックを外すために押せる", () => {
  const store = newStore()
  const { state, actions } = store
  addPageIn(store, "s1", { type: "@matomezu/drawing:drawing", title: "ページ 2" })
  const enabled = (id: CommandId) => isEnabled(store, state.getState(), "s1", id)
  // 箱を置こうとしている（paper-place を出す）
  const placing = () => {
    if (screenOf(state.getState().window).stages[0]!.placing === NO_PLACING)
      actions.togglePlacing("s1", "@matomezu/box:shape-box")
  }
  const first = pagesOf(state.getState().books.b1 as Drawing)[0]!.id
  actions.openPage("s1", first)
  expect(actions.perform("@matomezu/base:page-lock", {}, { page: first }).ok).toBe(true)
  // 開いているページのロック: そのページを変えるコマンドは押せず、ブック単位のコマンドは押せる
  placing()
  expect(enabled("@matomezu/paper:paper-place")).toBe(false)
  expect(enabled("@matomezu/base:page-new")).toBe(true)
  expect(enabled("@matomezu/base:page-settings")).toBe(true)
  actions.openPage("s1", pagesOf(state.getState().books.b1 as Drawing)[1]!.id)
  placing()
  expect(enabled("@matomezu/paper:paper-place")).toBe(true)
  // ブックのロック: ブック単位のコマンドも押せない。ブックの設定は押せる
  expect(actions.perform("@matomezu/base:book-lock", {}, { book: "b1" }).ok).toBe(true)
  expect(enabled("@matomezu/base:page-new")).toBe(false)
  expect(enabled("@matomezu/paper:paper-place")).toBe(false)
  expect(enabled("@matomezu/base:book-settings")).toBe(true)
  // 一覧のアクションは開いているブックのロックで止めない
  expect(enabled("@matomezu/base:book-new")).toBe(
    isEnabled(newStore(), newStore().state.getState(), "s1", "@matomezu/base:book-new"),
  )
})

test("ロック中のページでは、ツールボックスから置けない（紙の置くコマンドも、スライドの置くコマンドも止められる）。外せば置ける", () => {
  const store = newStore()
  const { state, actions } = store
  const can = () => canPlace(store, state.getState(), "s1")
  for (const type of [DRAWING, SLIDE]) {
    addPageIn(store, "s1", { type, title: type })
    const page = pagesOf(state.getState().books.b1 as Drawing).at(-1)!.id
    actions.openPage("s1", page)
    expect(can()).toBe(true)
    expect(actions.perform("@matomezu/base:page-lock", {}, { page }).ok).toBe(true)
    expect(can()).toBe(false)
    expect(actions.perform("@matomezu/base:page-unlock", {}, { page }).ok).toBe(true)
    expect(can()).toBe(true)
  }
})

test("断りの文言は、認可ステップが止めたならそのステップの名前、ほかの理由なら呼ぶ側の文言", () => {
  const { actions } = newStore()
  expect(actions.perform("@matomezu/base:book-lock", {}, { book: "b1" }).ok).toBe(true)
  const done = actions.perform("@matomezu/base:book-update", { title: "x" }, { book: "b1" })
  const fallback = "@matomezu/tree:Does not fit on the paper" as MessageKey
  expect(done.ok || refusalMessage(CORE_CATALOG, done, fallback)).toBe(LOCK.title)
  expect(refusalMessage(CORE_CATALOG, { reason: "refused" }, fallback)).toBe(fallback)
  expect(refusalToast(CORE_CATALOG, { reason: "refused" }, fallback)).toEqual({ kind: "warn", message: fallback })
})

test("バックヤードのブックとその中のページは、利用者もロックできない（ロックの掛かった物をバックヤードに入れる変わりも止める）", () => {
  const lock = (id: string, on: { book: string } | { page: string }) =>
    performIn(yardWorld(), `@matomezu/base:${id}`, {}, on, yardCtx(USER))
  expect(lock("book-lock", { book: "b1" })).toMatchObject({ ok: false, permission: "@matomezu/base:lock" })
  expect(lock("page-lock", { page: "p1" })).toMatchObject({ ok: false, permission: "@matomezu/base:lock" })
  for (const entry of ["b1", "p1"])
    expect(performIn(yardWorld(), "@matomezu/base:entry-lock", { entry }, undefined, yardCtx(USER))).toMatchObject({
      ok: false,
      permission: "@matomezu/base:lock",
    })
  const action = CORE_CATALOG.actions.get("@matomezu/base:page-add")!
  const before = testBook("b1", "r1", [drawingPage("p1")])
  const entry = { backyard: TICKETS_HISTORY.id, workKey: roomKey("r1") }
  const kept = (after: Book, backyardEntry: object) =>
    LOCK.keeps!({
      kind: "folder",
      action,
      before,
      after,
      changes: changesOf(before, after),
      backyardEntry,
      actor: USER,
    })
  const lockedPage = { ...before, lineup: [drawingPage("p1", { locked: true })] }
  const lockedBook = { ...before, locked: true as const }
  expect([kept(lockedPage, { after: entry }), kept(lockedBook, { after: entry })]).toEqual([false, false])
  expect([kept(lockedPage, {}), kept(lockedBook, {})]).toEqual([true, true])
})
