// ex15 shelf: lists the entries right under a folder. A library change by an AI goes into the library history as seen if it is in the folder the shelf shows,
// and does not while folded (drawn but hidden). The system folder (the shelf folder) is added at the top of the library home when `createMatomezu` of matomezu/testing assembles and prepares the library
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { HOME_ID } from "matomezu"
import {
  BUILTIN_CONTROL_CENTER,
  BUILTIN_UI,
  createMatomezu,
  DEFAULT_LAYOUT,
  MatomezuProvider,
  placeAdded,
  WindowRoot,
} from "matomezu/testing"
import EX15_UI from "../ui"

afterEach(cleanup)

const settled = () => Promise.resolve()
const make = () =>
  createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX15_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
type M = ReturnType<typeof make>
const rowsOf = (m: M) => {
  const { pages, folders } = m.state.getState()
  return { pages: Object.values(pages), folders: Object.values(folders), settings: {} }
}
const libraryUndo = (m: M) => m.state.getState().history.library?.undo ?? []

// This screen `here` and `there`, which acts in place of an AI. Both start with a folder "箱" in the library home
async function pair() {
  const here = make()
  const there = make()
  const made = there.actions.perform("@matomezu/base:folder-create", { title: "箱", into: HOME_ID })
  await settled()
  const box = (made as { result: { folder: string } }).result.folder
  here.receive(rowsOf(there), [])
  // Tell this screen that an AI renamed the folder
  const renameByAI = async (title: string, act: string) => {
    const before = there.state.getState().folders[box]
    there.actions.perform("@matomezu/base:entry-rename", { entry: box, title })
    await settled()
    const after = there.state.getState().folders[box]
    here.receive(rowsOf(there), [], {
      by: "ai",
      act,
      actions: ["@matomezu/base:entry-rename"],
      library: { pages: {}, folders: { [box]: { before, after } } },
    })
  }
  return { here, box, renameByAI }
}

test("the shelf screen lists the entries right under the library home, and pressing a folder row goes into it", async () => {
  const { here } = await pair()
  render(
    <MatomezuProvider instance={here} layout={placeAdded(DEFAULT_LAYOUT, here.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  act(() => {
    here.actions.openScreen("ex15:shelf-screen", {})
  })
  const shelf = () => screen.getByRole("heading", { name: "たな" }).closest("section") as HTMLElement
  const names = () => [...shelf().querySelectorAll("li")].map(li => li.textContent)
  expect(names()).toContain("箱")
  fireEvent.click(screen.getByRole("button", { name: "箱" }))
  expect(names()).toEqual([])
})

test("a library change by an AI goes into the library history if it is in the folder the shelf shows; not while folded, and it does once unfolded", async () => {
  const { here, renameByAI } = await pair()
  here.actions.openScreen("ex15:shelf-screen", {})
  const shelf = here.state.getState().window.screens.find(s => s.def === "ex15:shelf-screen")?.id as string
  await renameByAI("AI の箱", "1")
  expect(libraryUndo(here)).toMatchObject([{ by: "ai" }])
  here.setPluginState("ex15:shelf-folded", shelf, true)
  await renameByAI("AI の箱 2", "2")
  expect(libraryUndo(here)).toHaveLength(1)
  here.setPluginState("ex15:shelf-folded", shelf, undefined)
  expect(libraryUndo(here)).toHaveLength(2)
})

test("the shelf folder comes after matomezu's own system folders in the library home (it writes no order) from assembly, and its name is looked up in the language of the user's setting", async () => {
  const here = make()
  here.actions.perform("@matomezu/base:settings-set", { values: { "@matomezu/base:lang": "matomezu:ja" } })
  await settled()
  render(
    <MatomezuProvider instance={here} layout={placeAdded(DEFAULT_LAYOUT, here.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  act(() => {
    here.actions.openScreen("ex15:shelf-screen", {})
  })
  const shelf = screen.getByRole("heading", { name: "たな" }).closest("section") as HTMLElement
  expect([...shelf.querySelectorAll("li")].slice(0, 10).map(li => li.textContent)).toEqual([
    "ワークルーム",
    "プロジェクト情報",
    "お気に入り",
    "ドキュメント",
    "画像",
    "データセット",
    "スクラップトレイ",
    "マニュアル",
    "サンプル",
    "たなのフォルダ",
  ])
})
