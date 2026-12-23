// チャートが指すデータセットを書庫で選ぶ（base の library-page-choose が、chart-dataset-set の定義の choosesPage を読んで選ばせる）と、
// 新しいデータセットを作るときの名前。選ばせる仕組みそのものは test/plugins/base/library-page-choose.test.ts

import { expect, test } from "bun:test"
import { NO_PAGE } from "../../../../web/src/core/book"
import { recentBookScreen } from "../../../../web/src/core/window"
import { LIBRARY_SCREEN } from "../../../../web/src/plugins/base/library"
import { CHART } from "../../../../web/src/plugins/page-types/data/chart/chart"
import { CHART_DATASET_NEW } from "../../../../web/src/plugins/page-types/data/chart/dataset-commands"
import { DATASET, DATASETS } from "../../../../web/src/plugins/page-types/data/dataset"
import { settleIn, sizedStore } from "../../../support"

const CHOOSING = "@matomezu/base:library-choosing"
const SET = "@matomezu/data:chart-dataset-set"
const NEW = "@matomezu/data:chart-dataset-new"
const PAGE_CHOOSE = "@matomezu/base:library-page-choose"

function setup({ settled = true } = {}) {
  const store = sizedStore()
  if (settled) settleIn(store)
  const { state, actions } = store
  const perform = actions.perform as (id: string, args: unknown, on?: unknown) => { ok: boolean; result?: unknown }
  const command = actions.command as (at: string, id: string, ...args: unknown[]) => boolean
  const folders = () => state.getState().folders
  const datasets = Object.values(folders()).find(f => f.folderRole === "folder" && f.systemFolder === DATASETS.id)
    ?.id as string
  const placed = perform("@matomezu/paper:item-place", { item: CHART.id, at: { x: 100, y: 100 } }, { page: "p1" })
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
  expect(choosingAt(screen)).toEqual({
    choose: "page",
    pageType: DATASET.id,
    stage,
    opened: "p1",
    command: SET,
    args: on,
  })
  const opened = (store.state.getState().pluginValues.screens[screen] as Record<string, unknown>)[
    "@matomezu/base:library-folder"
  ]
  expect(opened).toBe(datasets)
  expect(command(screen, "@matomezu/base:library-choose-place", { entry: page })).toBe(true)
  expect(datasetOf()).toBe(page)
  expect(library()).toBeUndefined()
})

test("データセットのフォルダが無ければ、選ぶのも新しく作るのも受けない", () => {
  const { command, chart, stage, library } = setup({ settled: false })
  const on = { page: "p1", item: chart }
  expect(command(stage, PAGE_CHOOSE, { command: SET, args: on })).toBe(false)
  expect(command(stage, NEW, { ...on, name: "データセット" })).toBe(false)
  expect(library()).toBeUndefined()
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

test("新しく作ったデータセットをチャートに書けなければ、作ったページをゴミ箱へ入れ、作れなかったとトーストで知らせる", () => {
  const { store, chart, state } = setup()
  const sent: { id: string; args: unknown }[] = []
  const toasts: unknown[] = []
  // ページは作れて、チャートに書くところだけ、理由を添えずに断られる
  const ops = {
    perform: (id: string, args: unknown) => {
      sent.push({ id, args })
      if (id === "@matomezu/base:page-create") return { ok: true, result: { page: "made" } }
      return id === "@matomezu/base:entry-trash" ? { ok: true, result: {} } : { ok: false, reason: "refused" }
    },
    showToast: (toast: unknown) => toasts.push(toast),
    openPageById: () => {
      throw new Error("作れなかったページは開かない")
    },
  }
  const ctx = { ...state.getState(), catalog: store.catalog.core, page: state.getState().pages.p1 }
  CHART_DATASET_NEW.run(ctx as never, ops as never, { page: "p1", item: chart, name: "売上" } as never)
  expect(sent.at(-1)).toEqual({ id: "@matomezu/base:entry-trash", args: { entry: "made" } })
  expect(toasts).toEqual([{ kind: "warn", message: "@matomezu/data:Could not make the dataset" }])
})
