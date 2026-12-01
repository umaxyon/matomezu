// フォローステップがバックヤードの中にした事（ブックの名前を変えるなど）は、画面の履歴に入れない。行ったアクションが自分で変えた物だけが段に入る
// （ブック・ページが対象のアクションと、書庫が対象のアクションの両方）
import { expect, test } from "bun:test"
import { USER } from "../../web/src/core/actor"
import { bulkActionOf, performBulk } from "../../web/src/core/bulk"
import type { EntryFollowStepDef } from "../../web/src/core/def/follow-step"
import { HOME_ID } from "../../web/src/core/folders"
import { withChanges } from "../../web/src/core/folders-changes"
import { LIBRARY_HISTORY } from "../../web/src/core/history"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { patchesToward } from "../../web/src/plugins/base/history/restore"
import { defineBuiltin } from "../../web/src/store/plugin"
import type { AIEditTicketOutcome } from "../../web/src/store/state"
import { createMatomezuInstance } from "../../web/src/store/store"
import { worldOf } from "../../web/src/store/world"
import { drawingPage, testBook } from "../lineup"
import { libraryWith, sequence } from "../support"

const DRAWING = "@matomezu/drawing:drawing"
const CARD = "@ex/card:card"
const YARD = "@ex/card:yard"
const YARD_FOLDER = `library-backyard-${YARD}`

// 図面のページ p2 が変わったら、バックヤードのブック b1 の名前を変える
const RETITLE_YARD: EntryFollowStepDef = {
  watches: { pagesOfType: DRAWING },
  writes: [],
  backyards: [YARD],
  follow: c =>
    c.id === "p2"
      ? { backyard: [{ backyard: YARD, key: { subject: CARD, id: "c1" }, does: "retitle", title: "応じた" }] }
      : {},
}

// ブック b1（ページ p1）をバックヤードに、ブック b2（ページ p2）を書庫ホームに置いた store
function setup(steps: readonly EntryFollowStepDef[] = [RETITLE_YARD], aiEditTicket?: (c: AIEditTicketOutcome) => void) {
  const library = libraryWith([testBook("b1", "B1", [drawingPage("p1")]), testBook("b2", "B2", [drawingPage("p2")])])
  const folders = {
    ...library.folders,
    [HOME_ID]: { folderRole: "home", id: HOME_ID, lineup: [{ kind: "book", id: "b2" }] },
    [YARD_FOLDER]: {
      folderRole: "backyard",
      id: YARD_FOLDER,
      backyard: YARD,
      lineup: [{ kind: "book", id: "b1", workKey: { subject: CARD, id: "c1" } }],
    },
  }
  const store = createMatomezuInstance({
    plugins: [...BUILTIN, defineBuiltin({ id: "@ex/card", backyards: [{ id: YARD }], followSteps: steps } as never)],
    controlCenter: BUILTIN_CONTROL_CENTER,
    saved: { pages: Object.values(library.pages), folders: Object.values(folders) } as never,
    lang: "ja",
    newId: sequence(),
    ...(aiEditTicket ? { aiEditTicket } : {}),
  })
  const state = () => store.state.getState()
  return { store, state }
}

const settled = () => Promise.resolve()

test("ページの直しに応じてバックヤードのブックの名前が変わっても、その名前は画面の履歴に入らない", async () => {
  const { store, state } = setup()
  expect(store.actions.perform("@matomezu/base:page-update", { title: "直した" }, { page: "p2" }).ok).toBe(true)
  await settled()
  expect(state().folders.b1).toMatchObject({ title: "応じた" })
  const step = state().history.b2?.undo.at(-1)
  expect(Object.keys(step?.pages ?? {})).toEqual(["p2"])
  expect(Object.keys(step?.folders ?? {})).toEqual([])
  expect(state().history.b1).toBeUndefined()
})

test("書庫の操作に応じてバックヤードのブックの名前が変わっても、その名前は書庫の履歴に入らない", async () => {
  const { store, state } = setup()
  expect(store.actions.perform("@matomezu/base:entry-trash", { entry: "b2" }).ok).toBe(true)
  await settled()
  expect(state().folders.b1).toMatchObject({ title: "応じた" })
  const step = state().history[LIBRARY_HISTORY]?.undo.at(-1)
  expect(Object.keys(step?.folders ?? {}).sort()).toEqual([HOME_ID, "library-trash"])
  expect(Object.keys(step?.pages ?? {})).toEqual([])
})

// 図面のページが足されたら、そのページを持つバックヤードのブック b1 の名前を変える（アクションが自分で変えた b1 の並びと、同じ行を変える）
const RETITLE_ON_MADE: EntryFollowStepDef = {
  ...RETITLE_YARD,
  follow: c =>
    c.kinds.includes("made")
      ? { backyard: [{ backyard: YARD, key: { subject: CARD, id: "c1" }, does: "retitle", title: "応じた" }] }
      : {},
}

test("アクションと応じた変わりが同じブックの行を変えたら、段にはアクションの分だけが入り、戻すと応じた名前は残る", async () => {
  const { store, state } = setup([RETITLE_ON_MADE])
  store.actions.showBook("b1")
  const done = store.actions.perform("@matomezu/base:page-add", { type: DRAWING, title: "足した" }, { book: "b1" })
  expect(done.ok).toBe(true)
  await settled()
  expect(state().folders.b1).toMatchObject({ title: "応じた" })
  const step = state().history.b1?.undo.at(-1)
  expect(step?.folders.b1).toMatchObject({ before: { title: "B1" }, after: { title: "B1" } })
  const back = store.actions.perform("@matomezu/base:history-revert", {
    outermosts: [{ kind: "book" as const, id: "b1" }],
    pages: patchesToward(step?.pages ?? {}, "before"),
    folders: patchesToward(step?.folders ?? {}, "before"),
  })
  expect(back.ok).toBe(true)
  await settled()
  expect(state().folders.b1).toMatchObject({ title: "応じた" })
  expect(state().folders.b1?.lineup.map(r => r.id)).toEqual(["p1"])
})

// 窓で行った段と、同じアクションを常駐が行って AI の変更として届いた段（見えたら差し込まれる）が同じになる
async function bothWays(steps: readonly EntryFollowStepDef[], book: string, action: string, args: unknown, on: object) {
  const mine = setup(steps)
  mine.store.actions.showBook(book)
  const own = mine.store.actions.perform(action as never, args as never, on as never)
  if (!own.ok) throw new Error(JSON.stringify(own))
  await settled()
  const theirs = setup(steps)
  const rowsOf = (t: { pages: object; folders: object }) => ({
    pages: Object.values(t.pages),
    folders: Object.values(t.folders),
    settings: {},
  })
  theirs.store.receive(rowsOf(theirs.state()) as never, [])
  const done = performBulk(
    worldOf(theirs.state()),
    [bulkActionOf({ action, args, on: on as never, ids: ["n1"] }, sequence("s"), "2026-12-01T00:00:00.000Z")],
    { catalog: theirs.store.catalog.core, controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", actor: USER },
  )
  if (!done.ok) throw new Error(JSON.stringify(done))
  const after = withChanges(theirs.state(), done.changes ?? { pages: {}, folders: {} })
  theirs.store.receive(rowsOf(after) as never, [], {
    by: "ai",
    act: "1",
    actions: [action],
    ...(done.actionRows ? { actionRows: done.actionRows as never } : {}),
  })
  theirs.store.actions.showBook(book)
  for (const id of Object.keys(done.changes?.pages ?? {})) theirs.store.actions.showBook(book, id)
  const stepOf = (h: { undo: readonly { pages: object; folders: object }[] } | undefined) =>
    h?.undo.map(u => ({ pages: u.pages, folders: u.folders }))
  return { mine: mine.state(), theirs: theirs.state(), stepOf, done }
}

test("AI の変更でも、応じた変わりはまだ見ていない変更に入れず、同じ行はアクションの分だけが入る（窓で行った段と同じ）", async () => {
  // 応じた変わりだけが b1 を変える: どちらの道でも b1 の段は無い
  const only = await bothWays([RETITLE_YARD], "b1", "@matomezu/base:page-update", { title: "AI" }, { page: "p2" })
  expect(only.done.followOnly).toEqual(["b1"])
  expect(only.theirs.folders.b1).toMatchObject({ title: "応じた" })
  expect(only.stepOf(only.theirs.history.b1)).toBeUndefined()
  expect(only.stepOf(only.mine.history.b1)).toBeUndefined()
  // アクションと応じた変わりが同じ b1 を変える: どちらの道でも、段の b1 は並びだけが変わり、名前は前のまま
  const both = await bothWays(
    [RETITLE_ON_MADE],
    "b1",
    "@matomezu/base:page-add",
    { type: DRAWING, title: "足した" },
    { book: "b1" },
  )
  expect(both.done.followOnly).toBeUndefined()
  const theirs = both.stepOf(both.theirs.history.b1)
  expect(theirs).toHaveLength(1)
  expect(theirs).toEqual(both.stepOf(both.mine.history.b1))
  expect(theirs?.[0]?.folders).toMatchObject({ b1: { before: { title: "B1" }, after: { title: "B1" } } })
})

test("AI の変更でも、応じた変わりが上書きした、まだ見ていない変更は捨て、消えたと AI に知らせる", () => {
  const told: AIEditTicketOutcome[] = []
  const { store, state } = setup([RETITLE_YARD], c => told.push(c))
  const rowsOf = (t: { pages: object; folders: object }) =>
    ({ pages: Object.values(t.pages), folders: Object.values(t.folders), settings: {} }) as never
  store.receive(rowsOf(state()), [])
  const retitled = (title: string) => ({
    ...state(),
    folders: { ...state().folders, b1: { ...state().folders.b1, title } },
  })
  // AI が b1 の名前を変える（b1 は開いていないので、まだ見ていない）
  store.receive(rowsOf(retitled("AI")), [], { by: "ai", act: "1", actions: ["@matomezu/base:entry-rename"] })
  expect(told).toEqual([])
  // 次の AI の変更に応じて、フォローステップだけが b1 の名前を変える
  const was = state().folders.b1
  store.receive(rowsOf(retitled("応じた")), [], {
    by: "ai",
    act: "2",
    actions: ["@matomezu/base:page-update"],
    actionRows: { pages: {}, folders: { b1: { before: was, after: was } } },
  })
  expect(told).toMatchObject([{ act: "1", outcome: "lost", entry: "b1" }])
  store.actions.showBook("b1")
  expect(state().history.b1).toBeUndefined()
})
