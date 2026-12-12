// Binds the ex12 UI: widgets that draw a screen arrangement or a screen can be placed in the slot named after the definition's id (it is the plugin's own definition, so it is placed there without writing place)
import { definePluginUi, defineWidget } from "matomezu/ui"
import { EX12, EX12_PANEL, EX12_STACK } from "."
import { kit } from "./kit"
import { Ex12Panel, Ex12Stack, Ex12Switch } from "./views"

// Draws the screen arrangement that stacks vertically. It places screens, so it opens a slot per screen definition (screens)
export const EX12_STACK_VIEW = defineWidget({
  id: kit.name("stack-view"),
  slots: [EX12_STACK.id],
  screens: true,
  view: Ex12Stack,
})

export const EX12_PANEL_VIEW = defineWidget({
  id: kit.name("panel-view"),
  slots: [EX12_PANEL.id],
  view: Ex12Panel,
})

export const EX12_SWITCH = defineWidget({
  id: kit.name("switch"),
  title: kit.message("Stack switch"),
  slots: ["@matomezu/base:stage-top"],
  place: "@matomezu/base:stage-top",
  view: Ex12Switch,
})

export const EX12_UI = definePluginUi(EX12, { widgets: [EX12_STACK_VIEW, EX12_PANEL_VIEW, EX12_SWITCH] })

export default EX12_UI

declare module "matomezu/catalog" {
  interface WidgetTable {
    "ex12:stack-view": typeof EX12_STACK_VIEW
    "ex12:panel-view": typeof EX12_PANEL_VIEW
    "ex12:switch": typeof EX12_SWITCH
  }
}
