// コントロールセンターのコンテンツエリアを替えるキー（郵便箱 M・書庫 B・プロジェクト P）: コントロールセンターで効き、ブックスクリーンとテキストFormの中では効かない
import { expect, test } from "bun:test"
import { CONTENT_AREA, CONTROL_CENTER_SCREEN } from "../../../web/src/plugins/control-center"
import {
  type LIBRARY_AREA_SHOW,
  MAILBOX_AREA_SHOW,
  PROJECTS_AREA_SHOW,
} from "../../../web/src/plugins/control-center/content-areas"
import { LIBRARY_AREA, MAILBOX_AREA, PROJECTS_AREA } from "../../../web/src/plugins/control-center/slots"
import { isActive } from "../../../web/src/store/commands"
import { newStore, showBooks, showCenter } from "../../support"

const centerOf = (store: ReturnType<typeof newStore>) => {
  const screen = store.state.getState().window.screens.find(s => s.def === CONTROL_CENTER_SCREEN.id)
  if (!screen) throw new Error("no control center")
  return screen.id
}
const areaOf = (store: ReturnType<typeof newStore>) =>
  store.state.getState().pluginValues.screens[centerOf(store)]?.[CONTENT_AREA.id]

test("コントロールセンターで M・B・P を押すと、郵便箱・書庫・プロジェクトの画面に替わり、出している画面のコマンドが押された状態になる", () => {
  const store = newStore()
  showCenter(store)
  const active = (command: typeof MAILBOX_AREA_SHOW.id | typeof LIBRARY_AREA_SHOW.id | typeof PROJECTS_AREA_SHOW.id) =>
    isActive(store as never, store.state.getState(), centerOf(store), command)
  expect(store.actions.pressKey("M")).toBe(true)
  expect(areaOf(store)).toBe(MAILBOX_AREA)
  expect(active(MAILBOX_AREA_SHOW.id)).toBe(true)
  expect(active(PROJECTS_AREA_SHOW.id)).toBe(false)
  expect(store.actions.pressKey("B")).toBe(true)
  expect(areaOf(store)).toBe(LIBRARY_AREA)
  expect(store.actions.pressKey("P")).toBe(true)
  expect(areaOf(store)).toBe(PROJECTS_AREA)
  expect(active(PROJECTS_AREA_SHOW.id)).toBe(true)
})

test("書庫の画面の中に焦点があっても、B・M・P はコントロールセンターのキーとして効く", () => {
  const store = newStore()
  showCenter(store)
  expect(store.actions.pressKey("B")).toBe(true)
  expect(store.actions.pressKey("M", ["@matomezu/base:library"])).toBe(true)
  expect(areaOf(store)).toBe(MAILBOX_AREA)
})

test("テキストFormが名乗った範囲だけで引くとき（テキストFormの中）は、M で画面は替わらない", () => {
  const store = newStore()
  showCenter(store)
  expect(store.actions.pressKey("M", ["@matomezu/base:wide-search-words"], "named")).not.toBe(true)
  expect(areaOf(store)).toBeUndefined()
})

test("ブックスクリーンでは、M・B・P でコントロールセンターの画面は替わらない", () => {
  const store = newStore()
  showBooks(store)
  store.actions.pressKey("M")
  store.actions.pressKey("B")
  expect(areaOf(store)).toBeUndefined()
})
