// コントロールセンターのランドマークの準備: 画面のボタンを指すスポットは、コンテンツエリアにその画面を出し、スポットを離れると前の画面に戻す。
// ツアーを「ここに留まる」で終えれば、出した画面のまま
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { startPlaceOf, TOUR_RUN, type TourRun } from "../../../web/src/plugins/base/tour-run/state"
import { CONTENT_AREA, CONTROL_CENTER_SCREEN } from "../../../web/src/plugins/control-center/control-center"
import { LIBRARY_AREA, PROJECTS_AREA } from "../../../web/src/plugins/control-center/slots"
import { PROJECTS_BUTTON_LANDMARK } from "../../../web/src/plugins/control-center/usage-tour"
import { pluginValueOf, WINDOW_PLACE } from "../../../web/src/store/plugin-state"
import { renderScreen } from "../../screen"

// 窓の中で見えているかは大きさで測るので、テストの間はどの要素にも大きさを持たせる。
// 吹き出しの鳥がこまごとに描き直すと描画を待ちきれないので、動きを減らす設定にする（鳥は止まって描かれる）
const rect = HTMLElement.prototype.getBoundingClientRect
const media = globalThis.matchMedia
beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10)
  globalThis.matchMedia = (query: string) =>
    Object.defineProperty(media(query), "matches", { value: query.includes("reduced-motion") })
})
afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = rect
  globalThis.matchMedia = media
})
afterEach(cleanup)

type Store = ReturnType<typeof renderScreen>
const controlCenter = (store: Store) =>
  store.state.getState().window.screens.find(s => s.def === CONTROL_CENTER_SCREEN.id)!.id
const area = (store: Store) => pluginValueOf(store.state.getState().pluginValues, controlCenter(store), CONTENT_AREA)

// 準備は、ツアーが替えた画面が描かれてから呼ばれる（描画を数回待つ）
async function frames() {
  for (let i = 0; i < 3; i++) await act(() => new Promise<void>(done => requestAnimationFrame(() => done())))
}

async function startWithLibrary(store: Store) {
  act(() => store.setPluginState(CONTENT_AREA.id, controlCenter(store), LIBRARY_AREA))
  const run: TourRun = {
    key: "k",
    spots: [
      { text: "プロジェクトです", landmark: PROJECTS_BUTTON_LANDMARK.id, view: CONTROL_CENTER_SCREEN.id },
      { text: "おしまい" },
    ],
    at: 0,
    seen: 1,
    asking: false,
    tourScreen: "none",
    from: startPlaceOf(store.state.getState().window),
  }
  act(() => store.setPluginState(TOUR_RUN.id, WINDOW_PLACE, run))
  await frames()
}
const tour = () => within(screen.getByRole("dialog", { name: "ツアー" }))

test("プロジェクトのボタンを指すスポットはプロジェクトを出し、次のスポットへ進むと書庫に戻す", async () => {
  const store = renderScreen()
  await startWithLibrary(store)
  expect(area(store)).toBe(PROJECTS_AREA)
  fireEvent.click(tour().getByRole("button", { name: "次へ" }))
  expect(area(store)).toBe(LIBRARY_AREA)
})

test("ここに留まって終えると、プロジェクトを出したまま", async () => {
  const store = renderScreen()
  await startWithLibrary(store)
  fireEvent.click(tour().getByRole("button", { name: "ツアーを終える" }))
  fireEvent.click(screen.getByRole("button", { name: "ここに留まる" }))
  expect(area(store)).toBe(PROJECTS_AREA)
})
