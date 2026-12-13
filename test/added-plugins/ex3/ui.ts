// Wire the UI of ex3: star view, dialogs, grid component, and the button to place in the row below the stage. The paper presentation uses the one from the built-in plugin
import { definePluginUi, defineWidget } from "matomezu/ui"
import { EX3 } from "."
import { GRID, STAR, STAR_ADD_DIALOG, STAR_EDIT_DIALOG } from "./board"
import { kit } from "./kit"
import { AddStarDialog, EditStarDialog, GridSetting, MintButton, STAR_ICON, StarView } from "./views"

export const EX3_MINT_BUTTON = defineWidget({
  id: kit.name("mint-button"),
  title: kit.message("Mint button"),
  slots: ["@matomezu/base:stage-top", "@matomezu/base:stage-bottom"],
  place: "@matomezu/base:stage-bottom",
  view: MintButton,
})

export const EX3_UI = definePluginUi(EX3, {
  items: { [STAR.id]: { view: StarView, icon: STAR_ICON } },
  settingViews: { [GRID.id]: { control: GridSetting } },
  dialogViews: { [STAR_ADD_DIALOG.id]: AddStarDialog, [STAR_EDIT_DIALOG.id]: EditStarDialog },
  widgets: [EX3_MINT_BUTTON],
})

export default EX3_UI

declare module "matomezu/catalog" {
  interface WidgetTable {
    "ex3:mint-button": typeof EX3_MINT_BUTTON
  }
}
