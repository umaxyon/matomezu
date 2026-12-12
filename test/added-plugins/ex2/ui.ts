// Wire the UI of ex2: diamond and kite views, dialogs and the flow direction component. The paper presentation uses the one from the built-in plugin.
// The kite look is wired with the base helper (artUiOf)
import { artUiOf, definePluginUi } from "matomezu/ui"
import { EX2 } from "."
import { DIAMOND, DIAMOND_ADD_DIALOG, DIAMOND_EDIT_DIALOG, FLOW_DIRECTION } from "./flow"
import { KITE } from "./kite"
import { AddDiamondDialog, DIAMOND_ICON, DiamondView, DirectionSetting, EditDiamondDialog } from "./views"

const KITE_UI = artUiOf([KITE])

export const EX2_UI = definePluginUi(EX2, {
  items: { [DIAMOND.id]: { view: DiamondView, icon: DIAMOND_ICON }, ...KITE_UI.items },
  settingViews: { [FLOW_DIRECTION.id]: { control: DirectionSetting } },
  dialogViews: {
    [DIAMOND_ADD_DIALOG.id]: AddDiamondDialog,
    [DIAMOND_EDIT_DIALOG.id]: EditDiamondDialog,
    ...KITE_UI.dialogViews,
  },
})

export default EX2_UI
