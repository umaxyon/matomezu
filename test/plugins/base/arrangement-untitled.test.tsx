// パーツポジションの画面: 並べ替え・隠せるスロットに置ける、名前の無い追加プラグインのウィジェット（W046）の行
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { userSetting } from "../../../web/src/core/settings"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { UI_MAPPING_CHANGES } from "../../../web/src/plugins/base/settings/ui-mapping-changes"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { pluginKit } from "../../../web/src/store/kit"
import { defineWidget, placeAdded } from "../../../web/src/ui/layout"
import { definePluginUi } from "../../../web/src/ui/plugin"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const kit = pluginKit("@ex/tile", defineMessages({}))
const TILE = definePluginUi(kit.plugin({}), {
  widgets: [
    defineWidget({
      id: kit.name("w"),
      slots: ["@matomezu/control-center:content-areas"],
      place: "@matomezu/control-center:content-areas",
      view: () => null,
    }),
  ],
})

test("名前の無い追加プラグインのウィジェットの行は、ウィジェットの id でなくプラグインの名前で出て、隠せる", () => {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    added: [TILE],
  })
  render(
    <MatomezuProvider instance={store} layout={placeAdded(DEFAULT_LAYOUT, store.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  fireEvent.click(screen.getByRole("button", { name: "全体設定", hidden: true }))
  fireEvent.click(screen.getByRole("tab", { name: "パーツポジション" }))
  const panel = screen.getByRole("tabpanel", { name: "パーツポジション" })
  fireEvent.click(within(panel).getByRole("switch"))
  expect(panel.textContent).toContain("@ex/tile")
  expect(panel.textContent).not.toContain("@ex/tile:w")
  fireEvent.click(within(panel).getByRole("checkbox", { name: "@ex/tileを出す" }))
  expect(
    JSON.stringify(userSetting(store.catalog.core, store.state.getState().settings, UI_MAPPING_CHANGES.id)),
  ).toContain("@ex/tile:w")
})
