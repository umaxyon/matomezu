// 使い方のツアー「タスクボード」: スポットの view（コントロールセンターが viewsInside に名乗るプロジェクトの画面）で、コンテンツエリアにプロジェクトの画面を出す。
// ランドマークの準備（taskboard/tour/tour-refs.tsx）は、一覧を指すスポットで一覧を開き、レーン・ストーリーの地図を指すスポットで最初に出ているタスクボードのボードを替える。
// 離れると、一覧とボードは前に戻す。設定は変えない
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { MOTION_MS } from "../../../web/src/plugins/base"
import { landmarkElement } from "../../../web/src/plugins/base/landmark/landmarks"
import { startPlaceOf, TOUR_RUN, type TourRun } from "../../../web/src/plugins/base/tour-run/state"
import type { UsageTourData } from "../../../web/src/plugins/base/usage-tour/usage-tour"
import { CONTENT_AREA, CONTROL_CENTER_SCREEN } from "../../../web/src/plugins/control-center/control-center"
import { MAILBOX_AREA, PROJECTS_AREA } from "../../../web/src/plugins/control-center/slots"
import { SHOWN_BOARD } from "../../../web/src/plugins/taskboard/board"
import { LIST_OPEN } from "../../../web/src/plugins/taskboard/project-list"
import { BOARD_LANES_LANDMARK, TASKBOARD_TOUR } from "../../../web/src/plugins/taskboard/tour"
import { pluginValueOf, WINDOW_PLACE } from "../../../web/src/store/plugin-state"
import { SAMPLE_BOOKS } from "../../sample-books"
import { renderScreen } from "../../screen"
import { worldRows } from "../../support"

// 窓の中で見えているかは大きさで測るので、テストの間はどの要素にも大きさを持たせる。鳥が描き直し続けないよう、動きを減らす設定にする
// （motion を true にしたテストだけ、ボードを替えるときに中身を滑らせる）
const rect = HTMLElement.prototype.getBoundingClientRect
const media = globalThis.matchMedia
let motion = false
beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10)
  globalThis.matchMedia = (query: string) =>
    Object.defineProperty(media(query), "matches", { value: !motion && query.includes("reduced-motion") })
})
afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = rect
  globalThis.matchMedia = media
})
afterEach(() => {
  cleanup()
  motion = false
})

type Store = ReturnType<typeof renderScreen>

const controlCenter = (store: Store) =>
  store.state.getState().window.screens.find(s => s.def === CONTROL_CENTER_SCREEN.id)!.id
const values = (store: Store) => store.state.getState().pluginValues
const area = (store: Store) => pluginValueOf(values(store), controlCenter(store), CONTENT_AREA) ?? PROJECTS_AREA
const listOpen = (store: Store) => pluginValueOf(values(store), WINDOW_PLACE, LIST_OPEN) ?? false
const shownBoard = (store: Store) => pluginValueOf(values(store), WINDOW_PLACE, SHOWN_BOARD) ?? {}

async function frames() {
  for (let i = 0; i < 3; i++) await act(() => new Promise<void>(done => requestAnimationFrame(() => done())))
}

// プロジェクトを 1 つ作り（projects が false なら作らない）、コンテンツエリアに郵便箱を出してから、ツアーのスポットを文だけ替えて始める
async function start({ projects = true, board }: { projects?: boolean; board?: "map" | "story" } = {}) {
  const store = renderScreen()
  act(() => store.receive({ ...worldRows(SAMPLE_BOOKS), settings: {} }, []))
  let project = ""
  if (projects) {
    act(() => {
      const done = store.actions.perform("@matomezu/taskboard:project-add", { name: "作る物", prefix: "W-" })
      project = done.ok ? (done.result as { project: string }).project : ""
    })
  }
  if (board === "map") act(() => store.setPluginState(SHOWN_BOARD.id, WINDOW_PLACE, { [project]: { kind: board } }))
  if (board === "story")
    act(() => {
      const done = store.actions.perform("@matomezu/taskboard:story-add", { project, name: "ログイン" })
      const story = done.ok ? (done.result as { story: string }).story : ""
      store.setPluginState(SHOWN_BOARD.id, WINDOW_PLACE, { [project]: { kind: "story", story } })
    })
  act(() => store.setPluginState(CONTENT_AREA.id, controlCenter(store), MAILBOX_AREA))
  const settings = store.state.getState().settings
  const run: TourRun = {
    key: "k",
    spots: (TASKBOARD_TOUR.data as UsageTourData).spots.map((s, i) => ({ ...s, text: `スポット ${i + 1}` })),
    at: 0,
    seen: 1,
    asking: false,
    tourScreen: "none",
    from: startPlaceOf(store.state.getState().window),
  }
  act(() => store.setPluginState(TOUR_RUN.id, WINDOW_PLACE, run))
  await frames()
  return { store, project, settings }
}
const next = async () => {
  fireEvent.click(within(screen.getByRole("dialog", { name: "ツアー" })).getByRole("button", { name: "次へ" }))
  await frames()
}
const missing = () => screen.queryByText("（指す物は今の画面に出ていません）")

test("スポットはプロジェクトの画面を見せるので、郵便箱を出していてもプロジェクトの画面にする。一覧を指すスポットは一覧を開き、離れると閉じる", async () => {
  const { store } = await start()
  expect(area(store)).toBe(PROJECTS_AREA)
  expect(missing()).toBeNull()
  expect(listOpen(store)).toBe(false)
  await next()
  expect(listOpen(store)).toBe(true)
  expect(missing()).toBeNull()
  await next()
  expect(listOpen(store)).toBe(false)
})

test("レーンを指すスポットはプロジェクトボードに、ストーリーの地図を指すスポットはストーリーの地図にし、離れると前に戻す。設定は変えない", async () => {
  const { store, project, settings } = await start({ board: "map" })
  await next()
  await next()
  expect(missing()).toBeNull()
  await next()
  expect(shownBoard(store)).toEqual({ [project]: { kind: "project" } })
  expect(missing()).toBeNull()
  await next()
  expect(shownBoard(store)).toEqual({ [project]: { kind: "map" } })
  expect(missing()).toBeNull()
  await next()
  expect(shownBoard(store)).toEqual({ [project]: { kind: "map" } })
  expect(store.state.getState().settings).toEqual(settings)
})

test("はじめのプロジェクトボードのままなら、レーンを指すスポットは何も入れず、ストーリーの地図を離れると入れる前に戻す", async () => {
  const { store, project } = await start()
  await next()
  await next()
  await next()
  expect(shownBoard(store)).toEqual({})
  await next()
  expect(shownBoard(store)).toEqual({ [project]: { kind: "map" } })
  await next()
  expect(shownBoard(store)).toEqual({})
})

test("プロジェクトが無くても、プロジェクトの画面を出し、一覧を指すスポットは指す物を出す", async () => {
  const { store } = await start({ projects: false })
  expect(area(store)).toBe(PROJECTS_AREA)
  expect(missing()).toBeNull()
  await next()
  expect(listOpen(store)).toBe(true)
  expect(missing()).toBeNull()
})

test("ストーリーのボードから滑らせてプロジェクトボードにしても、前の中身が外れたあと、レーンのランドマークは今の中身に残る", async () => {
  const { store, project } = await start({ board: "story" })
  await next()
  await next()
  // レーンを指すスポットへ移るときだけ、中身を滑らせる
  motion = true
  fireEvent.click(within(screen.getByRole("dialog", { name: "ツアー" })).getByRole("button", { name: "次へ" }))
  motion = false
  await frames()
  expect(shownBoard(store)[project]).toEqual({ kind: "project" })
  expect(document.querySelectorAll("[data-pane]").length).toBe(2)
  await act(() => new Promise<void>(done => setTimeout(done, MOTION_MS + 50)))
  expect(document.querySelectorAll("[data-pane]").length).toBe(1)
  expect(landmarkElement(BOARD_LANES_LANDMARK.id)).not.toBeNull()
})
