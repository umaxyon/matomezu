// コンテンツエリアのボタン（content-area-tile）に dialog を書くと、押してもコンテンツエリアを替えずにそのダイアログを開く。
// 見本のプラグインの文言とダイアログは台帳（core/catalog.ts）に書き足さないので、型はキャストで通す
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { CONTROL_CENTER_MESSAGES } from "../../../web/src/plugins/control-center/messages"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { pluginKit } from "../../../web/src/store/kit"
import { defineWidget, placeAdded } from "../../../web/src/ui/layout"
import { definePluginUi } from "../../../web/src/ui/plugin"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const kit = pluginKit("@ex/tile", defineMessages({ Picker: { en: "Picker", ja: "選ぶ物" } }))
const PICK = kit.defineDialogWith<undefined>()({ id: "pick", title: "Picker" })
const AREA = defineWidget({
  id: kit.name("area"),
  title: kit.message("Picker") as never,
  slots: ["@matomezu/control-center:content-areas"],
  place: "@matomezu/control-center:content-areas",
  "@matomezu/control-center:content-area-tile": {
    title: kit.message("Picker") as never,
    icon: <span>P</span>,
    dialog: PICK.id as never,
  },
  view: () => <div data-ex-area>area</div>,
})
const EX = definePluginUi(kit.plugin({ dialogs: [PICK] }), {
  widgets: [AREA],
  dialogViews: { [PICK.id]: () => <div data-ex-dialog>pick one</div> },
})

test("dialog の付いたボタンを押すと、コンテンツエリアはプロジェクトのまま、そのダイアログが開く", () => {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    added: [EX] as never,
  })
  render(
    <MatomezuProvider instance={store} layout={placeAdded(DEFAULT_LAYOUT, store.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const panel = screen.getByRole("button", { name: "全体設定", hidden: true }).closest("section")
  if (!(panel instanceof HTMLElement)) throw new Error("no user panel")
  const tile = (name: string) => within(panel).getByRole("button", { name, hidden: true })
  expect(tile(CONTROL_CENTER_MESSAGES.Projects.ja).getAttribute("aria-pressed")).toBe("true")
  act(() => fireEvent.click(tile("選ぶ物")))
  expect(document.querySelector("[data-ex-dialog]")).not.toBeNull()
  expect(tile("選ぶ物").getAttribute("aria-pressed")).toBe("false")
  expect(tile(CONTROL_CENTER_MESSAGES.Projects.ja).getAttribute("aria-pressed")).toBe("true")
})
