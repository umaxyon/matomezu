// ツアーのスポットが見せる画面（view）: 見せる前に、その画面を中に描くスクリーン（コントロールセンター）をカレントにして中の画面を替え、
// 終えて始める前の場所に戻るときに、替えた値を戻す（途中で利用者が替えていれば戻さない）。ここに留まって終えれば、替えたまま。
// view は、スクリーンの定義の id か、スクリーンが中に描くと名乗った画面の id（コントロールセンターのプロジェクトの画面）
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { currentScreen } from "../../../web/src/core/window"
import { LIBRARY_SCREEN } from "../../../web/src/plugins/base/library/screen"
import { type SpotRun, startPlaceOf, TOUR_RUN, type TourRun } from "../../../web/src/plugins/base/tour-run/state"
import { CONTENT_AREA, CONTROL_CENTER_SCREEN } from "../../../web/src/plugins/control-center/control-center"
import { LIBRARY_AREA, MAILBOX_AREA, PROJECTS_AREA } from "../../../web/src/plugins/control-center/slots"
import { pluginValueOf, WINDOW_PLACE } from "../../../web/src/store/plugin-state"
import { renderScreen } from "../../screen"

afterEach(cleanup)

function startOn(store: ReturnType<typeof renderScreen>, spots: SpotRun["spots"]) {
  const run: TourRun = {
    key: "k",
    spots,
    at: 0,
    seen: 1,
    asking: false,
    tourScreen: "none",
    from: startPlaceOf(store.state.getState().window),
  }
  act(() => store.setPluginState(TOUR_RUN.id, WINDOW_PLACE, run))
}

const controlCenter = (store: ReturnType<typeof renderScreen>) =>
  store.state.getState().window.screens.find(s => s.def === CONTROL_CENTER_SCREEN.id)!.id
const area = (store: ReturnType<typeof renderScreen>) =>
  pluginValueOf(store.state.getState().pluginValues, controlCenter(store), CONTENT_AREA)
const current = (store: ReturnType<typeof renderScreen>) => currentScreen(store.state.getState().window).def

test("書庫の画面を見せるスポットは、コントロールセンターをカレントにして中身の出る所に書庫を出し、最後まで見て終えると元の画面と中身に戻す", () => {
  const store = renderScreen()
  const before = { screen: current(store), area: area(store) }
  startOn(store, [{ text: "書庫です", view: LIBRARY_SCREEN.id }])
  expect(current(store)).toBe(CONTROL_CENTER_SCREEN.id)
  expect(area(store)).toBe(LIBRARY_AREA)
  fireEvent.click(within(screen.getByRole("dialog", { name: "ツアー" })).getByRole("button", { name: "終わる" }))
  expect({ screen: current(store), area: area(store) }).toEqual(before)
})

test("スクリーンの定義の無い、スクリーンが中に描くと名乗った画面（プロジェクトの画面）を見せるスポットは、中の画面をそれに替え、最後まで見て終えると戻す", () => {
  const store = renderScreen()
  act(() => store.setPluginState(CONTENT_AREA.id, controlCenter(store), MAILBOX_AREA))
  const before = { screen: current(store), area: area(store) }
  startOn(store, [{ text: "プロジェクトです", view: PROJECTS_AREA }])
  expect(current(store)).toBe(CONTROL_CENTER_SCREEN.id)
  expect(area(store)).toBe(PROJECTS_AREA)
  fireEvent.click(within(screen.getByRole("dialog", { name: "ツアー" })).getByRole("button", { name: "終わる" }))
  expect({ screen: current(store), area: area(store) }).toEqual(before)
  expect(before.area).toBe(MAILBOX_AREA)
})

test("ここに留まって終えると、出した画面のまま残す", () => {
  const store = renderScreen()
  startOn(store, [{ text: "書庫です", view: LIBRARY_SCREEN.id }, { text: "次" }])
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "ツアー" })).getByRole("button", { name: "ツアーを終える" }),
  )
  fireEvent.click(screen.getByRole("button", { name: "ここに留まる" }))
  expect(current(store)).toBe(CONTROL_CENTER_SCREEN.id)
  expect(area(store)).toBe(LIBRARY_AREA)
})

test("どこにも出せない画面を言うスポットは、窓を替えずに吹き出しを出す", () => {
  const store = renderScreen()
  const before = current(store)
  startOn(store, [{ text: "無い画面", view: "@acme/none:screen" }])
  expect(current(store)).toBe(before)
  expect(screen.getByRole("dialog", { name: "ツアー" }).textContent).toContain("無い画面")
})

test("ツアーの途中で利用者が中の画面を替えていれば、終えて戻っても戻さない", () => {
  const store = renderScreen()
  startOn(store, [{ text: "書庫です", view: LIBRARY_SCREEN.id }])
  act(() => store.setPluginState(CONTENT_AREA.id, controlCenter(store), MAILBOX_AREA))
  fireEvent.click(within(screen.getByRole("dialog", { name: "ツアー" })).getByRole("button", { name: "終わる" }))
  expect(area(store)).toBe(MAILBOX_AREA)
})

test("書庫のスクリーンが別に開いていても、書庫の画面を見せるスポットはコントロールセンターの中に書庫を出す（ランドマークはコントロールセンターの物を指す）", () => {
  const store = renderScreen()
  const book = currentScreen(store.state.getState().window).id
  act(() => {
    expect(store.actions.openScreen(LIBRARY_SCREEN.id, {})).toBe(true)
    store.actions.makeScreenCurrent(book)
  })
  startOn(store, [{ text: "書庫です", view: LIBRARY_SCREEN.id }])
  expect(current(store)).toBe(CONTROL_CENTER_SCREEN.id)
  expect(area(store)).toBe(LIBRARY_AREA)
})

test("カレントスクリーンが見せる画面の定義の物なら、窓を替えない", () => {
  const store = renderScreen()
  act(() => {
    store.actions.openScreen(LIBRARY_SCREEN.id, {})
  })
  startOn(store, [{ text: "書庫です", view: LIBRARY_SCREEN.id }])
  expect(current(store)).toBe(LIBRARY_SCREEN.id)
})
