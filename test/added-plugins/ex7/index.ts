// ex7: an added plugin with a shape that answers the weight method of ex6. It reads the integration point ex6-spec of ex6 for types only and
// writes the method "ex6:weight" that ex6 added to the extension point (it does not read the code of ex6)
import type {} from "ex6-spec"
import { definePlugin } from "matomezu"
import { CRATE, YARD } from "./crate"
import { kit } from "./kit"

export const EX7 = definePlugin(kit.plugin({ pageTypes: [YARD], items: [CRATE] }))

export default EX7

declare module "matomezu/catalog" {
  interface PageTypeTable {
    "ex7:yard": typeof YARD
  }
  interface ItemTable {
    "ex7:crate": typeof CRATE
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
