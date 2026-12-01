// フォローステップがバックヤードの中にした事（ブックの名前を変えるなど）は、画面の履歴に入れない。行ったアクションが自分で変えた物だけが段に入る
// （ブック・ページが対象のアクションと、書庫が対象のアクションの両方）
import { expect, test } from "bun:test"
import type { EntryFollowStepDef } from "../../web/src/core/def/follow-step"
import { HOME_ID } from "../../web/src/core/folders"
import { LIBRARY_HISTORY } from "../../web/src/core/history"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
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
function setup() {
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
    plugins: [
      ...BUILTIN,
      defineBuiltin({ id: "@ex/card", backyards: [{ id: YARD }], followSteps: [RETITLE_YARD] } as never),
    ],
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
  expect(state().folders.b1?.folderRole === "book" && state().folders.b1.title).toBe("応じた")
  const step = state().history.b2?.undo.at(-1)
  expect(Object.keys(step?.pages ?? {})).toEqual(["p2"])
  expect(Object.keys(step?.folders ?? {})).toEqual([])
  expect(state().history.b1).toBeUndefined()
})

test("書庫の操作に応じてバックヤードのブックの名前が変わっても、その名前は書庫の履歴に入らない", async () => {
  const { store, state } = setup()
  expect(store.actions.perform("@matomezu/base:entry-trash", { entry: "b2" }).ok).toBe(true)
  await settled()
  expect(state().folders.b1?.folderRole === "book" && state().folders.b1.title).toBe("応じた")
  const step = state().history[LIBRARY_HISTORY]?.undo.at(-1)
  expect(Object.keys(step?.folders ?? {}).sort()).toEqual([HOME_ID, "library-trash"])
  expect(Object.keys(step?.pages ?? {})).toEqual([])
})
