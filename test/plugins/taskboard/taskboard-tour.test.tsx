// 使い方のツアー「タスクボード」「ストーリーマップ」: ツアー用のプロジェクトだけを出し、スポットの view（コントロールセンターのプロジェクトの画面）で順に指す。
// ランドマークの準備（taskboard/tour/tour-refs.tsx）は、一覧の物を指すと一覧を開き、レーンの物・ストーリーの地図を指すとそのボードを出す。
// 「ストーリーマップ」の矢印と右の枠の物を指すと、そのストーリーを選ぶ。離れると、一覧とボードと選びは前に戻す。設定は変えない
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { MOTION_MS } from "../../../web/src/plugins/base"
import { landmarkElement } from "../../../web/src/plugins/base/landmark/landmarks"
import { startPlaceOf, TOUR_RUN, type TourRun } from "../../../web/src/plugins/base/tour-run/state"
import type { SpotTourData } from "../../../web/src/plugins/base/usage-tour/usage-tour"
import { CONTENT_AREA, CONTROL_CENTER_SCREEN } from "../../../web/src/plugins/control-center/control-center"
import { MAILBOX_AREA, PROJECTS_AREA } from "../../../web/src/plugins/control-center/slots"
import { SHOWN_BOARD } from "../../../web/src/plugins/taskboard/board"
import { LIST_OPEN } from "../../../web/src/plugins/taskboard/project-list"
import { PROJECT_SETTINGS_DIALOG } from "../../../web/src/plugins/taskboard/project-settings"
import { STORY } from "../../../web/src/plugins/taskboard/story"
import {
  BOARD_LANES_LANDMARK,
  BOARD_SWITCH_LANDMARK,
  LANE_TITLE_LANDMARK,
  PROJECT_CHECK_LANDMARK,
  PROJECT_GRIP_LANDMARK,
  PROJECT_LIST_LANDMARK,
  PROJECT_SETTINGS_LANDMARK,
  STORY_MAP_LANDMARK,
  STORY_MAP_TOUR,
  TASKBOARD_TOUR,
  TICKET_ADD_LANDMARK,
  TICKET_CARD_LANDMARK,
  TOUR_STORY,
} from "../../../web/src/plugins/taskboard/tour"
import { TOUR_PROJECT_MAKE, TourProjectSchema } from "../../../web/src/plugins/taskboard/tour/data"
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

// ツアー用のプロジェクトを作り、コンテンツエリアに郵便箱を出してから、ツアーを始めた様子にする。
// spots はスポットのランドマーク（省けばツアーのスポットの全部）。board が map なら、先にストーリーの地図を出しておく
async function start({
  spots,
  board,
  tourData = true,
}: {
  spots?: readonly string[]
  board?: "map" | "story"
  tourData?: boolean
} = {}) {
  const store = renderScreen()
  act(() => store.receive({ ...worldRows(SAMPLE_BOOKS), settings: {} }, []))
  const perform = (action: string, args: unknown) => {
    const done = (store.actions.perform as (id: string, args: unknown) => { ok: boolean; result?: unknown })(
      action,
      args,
    )
    if (!done.ok) throw new Error(JSON.stringify(done))
    return done.result
  }
  let project = ""
  let made: Record<string, unknown> = {}
  act(() => {
    perform("@matomezu/taskboard:project-add", { name: "今の物", prefix: "W-" })
    if (!tourData) return
    store.startWindowOnly()
    const result = perform(TOUR_PROJECT_MAKE.id, { tour: TASKBOARD_TOUR.id })
    project = TourProjectSchema.parse(result).project
    made = { [TOUR_PROJECT_MAKE.id]: result }
  })
  if (board === "map") act(() => store.setPluginState(SHOWN_BOARD.id, WINDOW_PLACE, { [project]: { kind: board } }))
  if (board === "story") {
    const stories = Object.values(store.state.getState().records[STORY.id] ?? {}) as { id: string }[]
    act(() =>
      store.setPluginState(SHOWN_BOARD.id, WINDOW_PLACE, { [project]: { kind: "story", story: stories[0]!.id } }),
    )
  }
  act(() => store.setPluginState(CONTENT_AREA.id, controlCenter(store), MAILBOX_AREA))
  const settings = store.state.getState().settings
  const shown = spots?.map(landmark => ({ landmark, view: PROJECTS_AREA })) ?? TOUR_SPOTS
  const run: TourRun = {
    key: "k",
    spots: shown.map((s, i) => ({ ...s, text: `スポット ${i + 1}` })),
    at: 0,
    seen: 1,
    asking: false,
    tourScreen: "none",
    made,
    from: startPlaceOf(store.state.getState().window),
  }
  act(() => store.setPluginState(TOUR_RUN.id, WINDOW_PLACE, run))
  await frames()
  return { store, project, settings }
}
const TOUR_SPOTS = (TASKBOARD_TOUR.data as SpotTourData).spots
const next = async () => {
  fireEvent.click(within(screen.getByRole("dialog", { name: "ツアー" })).getByRole("button", { name: "次へ" }))
  await frames()
}
const missing = () => screen.queryByText("（指す物は今の画面に出ていません）")

test("どのスポットも指す物を出す。郵便箱を出していてもプロジェクトの画面にし、一覧の中を指す間だけ一覧を開く", async () => {
  const { store, settings } = await start()
  const inList: string[] = [PROJECT_LIST_LANDMARK.id, PROJECT_CHECK_LANDMARK.id, PROJECT_GRIP_LANDMARK.id]
  for (const [i, spot] of TOUR_SPOTS.entries()) {
    if (i > 0) await next()
    expect(area(store)).toBe(PROJECTS_AREA)
    expect([spot.landmark, missing()]).toEqual([spot.landmark, null])
    expect([spot.landmark, listOpen(store)]).toEqual([spot.landmark, inList.includes(spot.landmark ?? "")])
  }
  expect(store.state.getState().settings).toEqual(settings)
})

test("プロジェクト設定の中を指すスポットの間だけ、ツアー用のプロジェクトの設定を開いてタブを替え、幕をその上に出す。離れると閉じる", async () => {
  const { store, project } = await start({
    spots: [
      PROJECT_SETTINGS_LANDMARK.id,
      "@matomezu/taskboard:settings-general",
      "@matomezu/taskboard:settings-plugin-rows",
      "@matomezu/taskboard:settings-tags",
      "@matomezu/taskboard:settings-lanes",
      TICKET_ADD_LANDMARK.id,
    ],
  })
  const tab = () => document.querySelector('dialog[data-dialog-frame] [role="tab"][aria-selected="true"]')?.textContent
  const opened = () => store.state.getState().dialog
  expect(opened()).toBeNull()
  for (const title of ["全般", "全般", "チケットタグ", "レーン"]) {
    await next()
    expect(opened()).toMatchObject({ id: PROJECT_SETTINGS_DIALOG.id, args: { project } })
    expect([tab(), missing()]).toEqual([title, null])
    expect(document.activeElement?.closest("[data-cutout]")).not.toBeNull()
  }
  await next()
  expect(opened()).toBeNull()
  fireEvent.click(within(screen.getByRole("dialog", { name: "ツアー" })).getByRole("button", { name: "前へ" }))
  await frames()
  expect(tab()).toBe("レーン")
})

test("ツアー「ストーリーマップ」のどのスポットもストーリーの地図を出して指す物を見せ、右の枠の物を指す間だけそのストーリーを選ぶ。離れると戻す", async () => {
  const spots = (STORY_MAP_TOUR.data as SpotTourData).spots
  const { store, project, settings } = await start({
    spots: [...spots.map(s => s.landmark ?? ""), BOARD_SWITCH_LANDMARK.id],
  })
  const picked = () => pluginValueOf(values(store), WINDOW_PLACE, TOUR_STORY)
  for (const [i, spot] of spots.entries()) {
    if (i > 0) await next()
    expect([spot.landmark, missing()]).toEqual([spot.landmark, null])
    expect(shownBoard(store)).toEqual({ [project]: { kind: "map" } })
    const selects = /story-(side|number|prompt|progress|finish|board)$/.test(spot.landmark ?? "")
    expect([spot.landmark, typeof picked() === "string"]).toEqual([spot.landmark, selects])
    expect(document.querySelectorAll('[data-story-card][data-selected="true"]').length).toBe(selects ? 1 : 0)
  }
  await next()
  expect(shownBoard(store)).toEqual({})
  expect(store.state.getState().settings).toEqual(settings)
})

test("ツアーの間はツアー用のプロジェクトだけを出し、AI のワークルームが無くても［＋ チケット］を見せる", async () => {
  const { project } = await start()
  const boards = () => [...document.querySelectorAll("[data-board]")].map(b => b.getAttribute("data-board"))
  expect(boards()).toEqual([project])
  expect(landmarkElement(TICKET_ADD_LANDMARK.id)).not.toBeNull()
})

test("レーンの物を指すとプロジェクトボードに、ストーリーの地図を指すとストーリーの地図にし、離れると前に戻す", async () => {
  const { store, project, settings } = await start({
    board: "map",
    spots: [
      BOARD_SWITCH_LANDMARK.id,
      BOARD_LANES_LANDMARK.id,
      TICKET_CARD_LANDMARK.id,
      STORY_MAP_LANDMARK.id,
      BOARD_SWITCH_LANDMARK.id,
    ],
  })
  for (const kind of ["project", "project", "map", "map"] as const) {
    await next()
    expect(shownBoard(store)).toEqual({ [project]: { kind } })
    expect(missing()).toBeNull()
  }
  expect(store.state.getState().settings).toEqual(settings)
})

test("はじめのプロジェクトボードのままなら、レーンを指すスポットは何も入れず、ストーリーの地図を離れると入れる前に戻す", async () => {
  const { store, project } = await start({
    spots: [BOARD_LANES_LANDMARK.id, STORY_MAP_LANDMARK.id, BOARD_SWITCH_LANDMARK.id],
  })
  expect(shownBoard(store)).toEqual({})
  await next()
  expect(shownBoard(store)).toEqual({ [project]: { kind: "map" } })
  await next()
  expect(shownBoard(store)).toEqual({})
})

test("ストーリーのボードから滑らせてプロジェクトボードにしても、前の中身が外れたあと、レーンのランドマークは今の中身に付いている", async () => {
  const { store, project } = await start({
    board: "story",
    spots: [BOARD_SWITCH_LANDMARK.id, BOARD_LANES_LANDMARK.id],
  })
  // レーンを指すスポットへ移るときだけ、中身を滑らせる
  motion = true
  fireEvent.click(within(screen.getByRole("dialog", { name: "ツアー" })).getByRole("button", { name: "次へ" }))
  motion = false
  await frames()
  expect(shownBoard(store)[project]).toEqual({ kind: "project" })
  expect(document.querySelectorAll("[data-pane]").length).toBe(2)
  await act(() => new Promise<void>(done => setTimeout(done, MOTION_MS + 50)))
  expect(document.querySelectorAll("[data-pane]").length).toBe(1)
  for (const landmark of [BOARD_LANES_LANDMARK, LANE_TITLE_LANDMARK, TICKET_CARD_LANDMARK])
    expect(landmarkElement(landmark.id)).not.toBeNull()
})

test("ツアー用のプロジェクトが無いツアーでは、いくつも並ぶ物のランドマークを利用者のプロジェクトに付けず、一覧も開かない", async () => {
  const { store } = await start({
    tourData: false,
    spots: [PROJECT_CHECK_LANDMARK.id, LANE_TITLE_LANDMARK.id, TICKET_ADD_LANDMARK.id, BOARD_LANES_LANDMARK.id],
  })
  expect(document.querySelectorAll("[data-board]").length).toBe(1)
  for (let i = 0; i < 3; i++) {
    expect(missing()).not.toBeNull()
    expect(listOpen(store)).toBe(false)
    await next()
  }
  expect(missing()).toBeNull()
})
