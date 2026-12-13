// ex2: an added plugin with its own page type, shape and action (no React).
// The kite shape is built by passing the art to the base helper defineArt (kite.ts). Dialogs perform actions with usePerform (the add dialog places, the edit dialog answers; views.tsx)
import { definePlugin } from "matomezu"
import { ANSWER, DIAMOND, DIAMOND_ADD_DIALOG, DIAMOND_EDIT_DIALOG, FLOW, FLOW_DIRECTION } from "./flow"
import { kit } from "./kit"
import { KITE } from "./kite"

export const EX2 = definePlugin(
  kit.plugin({
    pageTypes: [FLOW],
    items: [DIAMOND, KITE.item],
    actions: [ANSWER],
    settings: [FLOW_DIRECTION],
    dialogs: [DIAMOND_ADD_DIALOG, DIAMOND_EDIT_DIALOG, KITE.add],
  }),
)

export default EX2

declare module "matomezu/catalog" {
  interface PageTypeTable {
    "ex2:flow": typeof FLOW
  }
  interface ItemTable {
    "ex2:diamond": typeof DIAMOND
    "ex2:shape-kite": typeof KITE.item
  }
  interface ActionTable {
    "ex2:diamond-answer": typeof ANSWER
  }
  interface SettingTable {
    "ex2:flow-direction": typeof FLOW_DIRECTION
  }
  interface DialogTable {
    "ex2:diamond-add": typeof DIAMOND_ADD_DIALOG
    "ex2:diamond-edit": typeof DIAMOND_EDIT_DIALOG
    "ex2:kite-add": typeof KITE.add
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
