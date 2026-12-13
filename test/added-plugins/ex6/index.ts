// ex6: an added plugin that asks the shapes of other plugins to answer. The method they answer is placed in the integration point ex6-spec (weight.ts)
import { definePlugin } from "matomezu"
import { kit } from "./kit"
import { PAGE_WEIGHT } from "./weight"

export const EX6 = definePlugin(kit.plugin({ actions: [PAGE_WEIGHT] }))

export default EX6

declare module "matomezu/catalog" {
  interface ActionTable {
    "ex6:page-weight": typeof PAGE_WEIGHT
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
