// ex1 の見た目を結ぶ: ダイアログの中身・ビルトインのページの設定の差し替え・ステージの上の行に置いてほしいボタン・コマンドのアイコン
import { definePluginUi, defineWidget } from "matomezu/ui"
import { EX1, HELLO, HELLO_DIALOG, INSPECT_DIALOG } from "."
import { kit } from "./kit"
import { Ex1Buttons, HELLO_ICON, HelloDialog, InspectDialog, PageSettingsInstead } from "./views"

export const EX1_BUTTONS = defineWidget({
  id: kit.name("buttons"),
  title: kit.message("Example buttons"),
  slots: ["@matomezu/base:stage-top", "@matomezu/base:stage-bottom"],
  place: "@matomezu/base:stage-top",
  view: Ex1Buttons,
})

export const EX1_UI = definePluginUi(EX1, {
  dialogViews: { [HELLO_DIALOG.id]: HelloDialog, [INSPECT_DIALOG.id]: InspectDialog },
  widgets: [EX1_BUTTONS],
  commandIcons: { [HELLO.id]: HELLO_ICON },
  overrides: { dialogViews: { "@matomezu/base:settings-dialog": PageSettingsInstead } },
})

export default EX1_UI

declare module "matomezu/catalog" {
  interface WidgetTable {
    "ex1:buttons": typeof EX1_BUTTONS
  }
}
