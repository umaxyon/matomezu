// 使い方のツアー「チケット」: ツアー用のチケットのスクリーンを、ツアーのスクリーン（一時スクリーン）として 1 枚開き、どのスポットも同じ 1 枚の物を指す
// （web/src/plugins/base/tour-run/tour-screen.tsx）。終えると閉じて、始めた所に戻る。利用者のチケットスクリーンの物は指さない
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { currentScreen } from "../../../web/src/core/window"
import { landmarkElement } from "../../../web/src/plugins/base/landmark/landmarks"
import { type SpotRun, TOUR_RUN } from "../../../web/src/plugins/base/tour-run/state"
import { type SpotTourData, USAGE_TOURS_DIALOG } from "../../../web/src/plugins/base/usage-tour/usage-tour"
import { BOOK_SCREEN } from "../../../web/src/plugins/base/window/slots"
import { TICKET_SCREEN } from "../../../web/src/plugins/taskboard/ticket-screen"
import { TICKET_TOUR } from "../../../web/src/plugins/taskboard/tour"
import { TICKET_NUMBER_LANDMARK } from "../../../web/src/plugins/taskboard/tour/ticket-landmarks"
import { pluginValueOf, WINDOW_PLACE } from "../../../web/src/store/plugin-state"
import { SAMPLE_BOOKS } from "../../sample-books"
import { renderScreen } from "../../screen"
import { worldRows } from "../../support"

const rect = HTMLElement.prototype.getBoundingClientRect
const media = globalThis.matchMedia
beforeAll(() => {
  // 動きを減らす設定にして、終えたらすぐ閉じさせる
  globalThis.matchMedia = (query: string) =>
    Object.defineProperty(media(query), "matches", { value: query.includes("reduced-motion") })
  HTMLElement.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10)
})
afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = rect
  globalThis.matchMedia = media
})
afterEach(cleanup)

type Store = ReturnType<typeof renderScreen>
const SPOTS = (TICKET_TOUR.data as SpotTourData).spots
const win = (store: Store) => store.state.getState().window
const transients = (store: Store) => win(store).screens.filter(s => s.transient)

async function frames() {
  for (let i = 0; i < 3; i++) await act(() => new Promise<void>(done => requestAnimationFrame(() => done())))
}

// 使い方のツアーの一覧から「チケット」を始める
async function start() {
  const store = renderScreen()
  act(() => store.receive({ ...worldRows(SAMPLE_BOOKS), settings: {} }, []))
  const from = currentScreen(win(store)).id
  act(() => store.actions.openDialog(from, USAGE_TOURS_DIALOG.id))
  const row = within(screen.getByRole("dialog", { name: "使い方のツアー" }))
    .getAllByRole("listitem")
    .find(li => li.textContent?.startsWith("チケット"))
  fireEvent.click(within(row!).getByRole("button", { name: "始める" }))
  await frames()
  return { store, from }
}
// ツアーの吹き出しのボタン name を押す（チケットスクリーンを描いた画面では、役割で探すのは遅い）
const press = async (name: string) => {
  fireEvent.click(screen.getByText(name, { selector: "button" }))
  await frames()
}

test("どのスポットも、同じ 1 枚のチケットスクリーンの物を指す。終えると閉じて始めた所に戻る", async () => {
  const { store, from } = await start()
  const opened = currentScreen(win(store))
  expect([opened.def, opened.transient]).toEqual([TICKET_SCREEN.id, true])
  for (const [i, spot] of SPOTS.entries()) {
    if (i > 0) await press("次へ")
    expect([spot.landmark, currentScreen(win(store)).id]).toEqual([spot.landmark, opened.id])
    expect([spot.landmark, landmarkElement(spot.landmark ?? "") !== null]).toEqual([spot.landmark, true])
  }
  await press("終わる")
  expect(transients(store)).toEqual([])
  expect(currentScreen(win(store)).id).toBe(from)
})

test("番号のスポットは、開いたチケットの番号の絵を、スクリーンを開いたまま出す", async () => {
  await start()
  await press("次へ")
  const parts = screen.getByRole("img", { name: "チケット番号の読み方の絵" }).querySelectorAll("b")
  const number = landmarkElement(TICKET_NUMBER_LANDMARK.id)?.firstElementChild?.textContent
  expect(number).toMatch(/^S02#.+-0004$/)
  expect([...parts].map(b => b.textContent).join("")).toBe(number!)
})

test("ほかのチケットのスクリーンの物には、ランドマークを付けない", async () => {
  const { store } = await start()
  const { ticket } = currentScreen(win(store)).props as { ticket: string }
  const others = Object.keys(store.state.getState().records["@matomezu/taskboard:ticket"] ?? {}).filter(
    t => t !== ticket,
  )
  act(() => store.actions.closeTransientScreen(currentScreen(win(store)).id))
  act(() => void store.actions.openScreen(TICKET_SCREEN.id, { ticket: others[0] }))
  await frames()
  expect(landmarkElement(TICKET_NUMBER_LANDMARK.id)).toBeNull()
})

test("スクリーンを見せるスポットからブックを見せるスポットへ移ると、前の 1 枚を閉じて開く。戻っても 1 枚だけ", async () => {
  const { store } = await start()
  const run = pluginValueOf(store.state.getState().pluginValues, WINDOW_PLACE, TOUR_RUN) as SpotRun
  const first = run.spots[0]!
  const book = Object.keys(store.state.getState().books)[0]!
  act(() => store.setPluginState(TOUR_RUN.id, WINDOW_PLACE, { ...run, spots: [first, { ...first, opens: { book } }] }))
  await frames()
  await press("次へ")
  expect(transients(store).map(s => s.def)).toEqual([BOOK_SCREEN])
  await press("前へ")
  expect(transients(store).map(s => s.def)).toEqual([TICKET_SCREEN.id])
})
