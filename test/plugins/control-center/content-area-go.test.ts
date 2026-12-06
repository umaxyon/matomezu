// 右プレスメニューの右プレスボタンのコマンド（コントロールセンターの郵便箱・書庫・プロジェクトを開く）: どこからでも、コントロールセンターをカレントスクリーンにして、その画面に替える。
// 押された状態は、コントロールセンターでその画面を出している間だけ
import { expect, test } from "bun:test"
import { CONTENT_AREA, CONTROL_CENTER_SCREEN } from "../../../web/src/plugins/control-center"
import {
  LIBRARY_AREA_GO,
  MAILBOX_AREA_GO,
  PROJECTS_AREA_GO,
} from "../../../web/src/plugins/control-center/content-areas"
import { LIBRARY_AREA, MAILBOX_AREA, PROJECTS_AREA } from "../../../web/src/plugins/control-center/slots"
import { isActive, isShown } from "../../../web/src/store/commands"
import { newStore, showBooks, showCenter } from "../../support"

type Store = ReturnType<typeof newStore>
const centerOf = (store: Store) => {
  const screen = store.state.getState().window.screens.find(s => s.def === CONTROL_CENTER_SCREEN.id)
  if (!screen) throw new Error("no control center")
  return screen.id
}
const areaOf = (store: Store) => store.state.getState().pluginValues.screens[centerOf(store)]?.[CONTENT_AREA.id]
const currentScreen = (store: Store) => store.state.getState().window.order.at(-1)

test("ブックスクリーン（ステージ s1）から押すと、コントロールセンターへ移り、その画面に替わる", () => {
  const store = newStore()
  showBooks(store)
  expect(isShown(store as never, store.state.getState(), "s1", MAILBOX_AREA_GO.id)).toBe(true)
  expect(isActive(store as never, store.state.getState(), "s1", LIBRARY_AREA_GO.id)).toBe(false)
  store.actions.command("s1", LIBRARY_AREA_GO.id)
  expect(currentScreen(store)).toBe(centerOf(store))
  expect(areaOf(store)).toBe(LIBRARY_AREA)
})

test("コントロールセンターで押すと、その画面に替わり、押された状態になる（ブックスクリーンからは押された状態にしない）", () => {
  const store = newStore()
  showCenter(store)
  const center = centerOf(store)
  store.actions.command(center, MAILBOX_AREA_GO.id)
  expect(areaOf(store)).toBe(MAILBOX_AREA)
  expect(isActive(store as never, store.state.getState(), center, MAILBOX_AREA_GO.id)).toBe(true)
  expect(isActive(store as never, store.state.getState(), center, PROJECTS_AREA_GO.id)).toBe(false)
  store.actions.command(center, PROJECTS_AREA_GO.id)
  expect(areaOf(store)).toBe(PROJECTS_AREA)
  showBooks(store)
  expect(isActive(store as never, store.state.getState(), "s1", PROJECTS_AREA_GO.id)).toBe(false)
})
