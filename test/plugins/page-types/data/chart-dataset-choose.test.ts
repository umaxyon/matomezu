// チャートが指すデータセットを書庫で選ぶ（base の library-page-choose が、chart-dataset-set の定義の choosesPage を読んで選ばせる）と、
// 新しいデータセットを作るときの名前

import { expect, test } from "bun:test"
import { NO_PAGE } from "../../../../web/src/core/book"
import { recentBookScreen } from "../../../../web/src/core/window"
import { LIBRARY_SCREEN } from "../../../../web/src/plugins/base/library"
import { chooseLookOf, chosenBy } from "../../../../web/src/plugins/base/library/choosing"
import { NOTHING_SHOWN } from "../../../../web/src/plugins/base/library/shown-rows"
import { DATA } from "../../../../web/src/plugins/page-types/data/chart/data"
import { DATASET, DATASETS } from "../../../../web/src/plugins/page-types/data/dataset"
import { settleIn, sizedStore } from "../../../support"

const CHOOSING = "@matomezu/base:library-choosing"
const SET = "@matomezu/data:chart-dataset-set"
const NEW = "@matomezu/data:chart-dataset-new"
const PAGE_CHOOSE = "@matomezu/base:library-page-choose"

function setup() {
  const store = sizedStore()
  settleIn(store)
  const { state, actions } = store
  const perform = actions.perform as (id: string, args: unknown, on?: unknown) => { ok: boolean; result?: unknown }
  const command = actions.command as (at: string, id: string, ...args: unknown[]) => boolean
  const folders = () => state.getState().folders
  const datasets = Object.values(folders()).find(f => f.folderRole === "folder" && f.systemFolder === DATASETS.id)
    ?.id as string
  const placed = perform("@matomezu/paper:item-place", { item: DATA.id, at: { x: 100, y: 100 } }, { page: "p1" })
  const chart = (placed.result as { item: string }).item
  const made = (title: string) => {
    const done = perform("@matomezu/base:page-create", { type: DATASET.id, folder: datasets, title })
    return (done.result as { page: string }).page
  }
  expect(actions.showBook("b1")).toBe(true)
  const book = recentBookScreen(state.getState().window)
  const stage = book?.stages.current as string
  const library = () => state.getState().window.screens.find(s => s.def === LIBRARY_SCREEN.id)?.id
  const choosingAt = (screen: string) =>
    (state.getState().pluginValues.screens[screen] as Record<string, unknown> | undefined)?.[CHOOSING]
  const datasetOf = () => {
    const page = state.getState().pages.p1 as unknown as { items: { id: string; props: { dataset?: string } }[] }
    return page.items.find(i => i.id === chart)?.props.dataset
  }
  return { store, state, perform, command, folders, datasets, chart, made, stage, library, choosingAt, datasetOf }
}

test("選ぶ: 書庫をデータセットのフォルダで開いて選び始め、データセットを選ぶとチャートがそれを指し、書庫が閉じる", () => {
  const { command, datasets, chart, made, stage, library, choosingAt, datasetOf, store } = setup()
  const page = made("売上")
  const on = { page: "p1", item: chart }
  expect(command(stage, PAGE_CHOOSE, { command: SET, args: on })).toBe(true)
  const screen = library() as string
  expect(choosingAt(screen)).toEqual({ choose: "page", pageType: DATASET.id, stage, command: SET, args: on })
  const opened = (store.state.getState().pluginValues.screens[screen] as Record<string, unknown>)[
    "@matomezu/base:library-folder"
  ]
  expect(opened).toBe(datasets)
  expect(command(screen, "@matomezu/base:library-choose-place", { entry: page })).toBe(true)
  expect(datasetOf()).toBe(page)
  expect(library()).toBeUndefined()
})

test("選ぶ: choosesPage を名乗らないコマンドには書庫を開かず、引数の形が合わなければ受けない", () => {
  const { command, chart, stage, library } = setup()
  expect(command(stage, PAGE_CHOOSE, { command: NEW, args: { page: "p1", item: chart } })).toBe(true)
  expect(library()).toBeUndefined()
  expect(command(stage, PAGE_CHOOSE, { command: SET })).toBe(false)
})

test("選べる行は、名乗ったタイプのページだけ（ほかのタイプのページ・フォルダは選べず、フォルダは中へ入れる）", () => {
  const { folders, datasets, made } = setup()
  const page = made("売上")
  const choosing = { choose: "page" as const, pageType: DATASET.id, stage: "s1", command: SET, args: {} }
  const typeOf = (id: string) => (id === page ? DATASET.id : id === "p1" ? "@matomezu/drawing:drawing" : undefined)
  expect(chosenBy(folders(), choosing, page, NOTHING_SHOWN, typeOf)).toEqual({ page })
  expect(chosenBy(folders(), choosing, "p1", NOTHING_SHOWN, typeOf)).toBeUndefined()
  expect(chooseLookOf(folders(), choosing, datasets, NOTHING_SHOWN, typeOf)).toEqual({
    chosen: undefined,
    enters: true,
  })
})

test("chart-dataset-set は、データセットでないページ・チャートでない物を受けない", () => {
  const { command, chart, stage, made, datasetOf } = setup()
  expect(command(stage, SET, { page: "p1", item: chart, chosen: "p1" })).toBe(false)
  expect(command(stage, SET, { page: "p1", item: "nothing", chosen: made("売上") })).toBe(false)
  expect(datasetOf()).toBeUndefined()
})

test("新しく作るデータセットの名前は、渡した名前で、フォルダの中で重なれば番号を付ける", () => {
  const { command, chart, stage, made, state, datasetOf } = setup()
  made("データセット")
  expect(command(stage, NEW, { page: "p1", item: chart, name: "データセット" })).toBe(true)
  const page = datasetOf() as string
  expect(page).toBeDefined()
  const meta = state.getState().pages[page] as unknown as { title: string } | undefined
  expect(meta === undefined ? NO_PAGE : meta.title).toBe("データセット 2")
})
