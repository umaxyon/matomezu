// ex4: an added plugin with a second connector (relation line). Used on the same page as the built-in line
import { definePlugin } from "matomezu"
import { kit } from "./kit"
import { MAP, RELATE, RELATION, RELATION_DRAW } from "./relation"

export const EX4 = definePlugin(
  kit.plugin({ pageTypes: [MAP], items: [RELATION], actions: [RELATE], commands: [RELATION_DRAW] }),
)

export default EX4

declare module "matomezu/catalog" {
  interface PageTypeTable {
    "ex4:map": typeof MAP
  }
  interface ItemTable {
    "ex4:relation": typeof RELATION
  }
  interface ActionTable {
    "ex4:relate": typeof RELATE
  }
  interface CommandTable {
    "ex4:relation-draw": typeof RELATION_DRAW
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
