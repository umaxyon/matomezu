// フォローステップがバックヤードの中にした事（ブックの名前を変えるなど）は、画面の履歴に入れない。行ったアクションが自分で変えた物だけが段に入る
// （ブック・ページが対象のアクションと、書庫が対象のアクションの両方）
import { expect, test } from "bun:test"
import type { EntryFollowStepDef } from "../../web/src/core/def/follow-step"
import { HOME_ID } from "../../web/src/core/folders"
import { LIBRARY_HISTORY } from "../../web/src/core/history"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { patchesToward } from "../../web/src/plugins/base/history/restore"
import { defineBuiltin } from "../../web/src/store/plugin"
import { createMatomezuInstance } from "../../web/src/store/store"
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
function setup(steps: readonly EntryFollowStepDef[] = [RETITLE_YARD]) {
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

test("AI の変更のうち、フォローステップだけがバックヤードの中で変えた物は、まだ見ていない変更に入れない", async () => {
  const ran = (followedOnly?: readonly string[]) => {
    const { store, state } = setup()
    const rows = () => ({
      pages: Object.values(state().pages),
      folders: Object.values(state().folders),
      settings: {},
    })
    store.receive(rows() as never, [])
    const now = state()
    const pages = { ...now.pages, p2: { ...now.pages.p2, title: "AI" } }
    const folders = { ...now.folders, b1: { ...now.folders.b1, title: "応じた" } }
    store.receive({ pages: Object.values(pages), folders: Object.values(folders), settings: {} } as never, [], {
      by: "ai",
      act: "1",
      actions: ["@matomezu/base:page-update"],
      ...(followedOnly ? { followedOnly } : {}),
    })
    store.actions.showBook("b1")
    return state().history.b1?.undo.length ?? 0
  }
  // 知らせが followedOnly を添えなければ、b1 の名前は AI の変更として b1 の画面の履歴に入る（このテストが見ている事を確かめる）
  expect(ran()).toBe(1)
  expect(ran(["b1"])).toBe(0)
})
