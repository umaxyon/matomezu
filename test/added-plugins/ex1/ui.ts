// Wire the UI of ex1: dialog contents, replacement of the built-in page settings, the button to place in the row above the stage, command icons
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
