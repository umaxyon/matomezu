// ex5: an added plugin with a shape that has no text and whose content field is not named `children` (tile), its own tool, tool set, and permission step (limit on the number of cards)
import { definePlugin } from "matomezu"
import { kit } from "./kit"
import { SHELF, SHELF_TOOLS, SORT_TOOL, TILE_ADD, TILE_LIMIT_PERMISSION, TILES, TILES_TOKENS } from "./tiles"

export const EX5 = definePlugin(
  kit.plugin({
    pageTypes: [SHELF],
    items: [TILES],
    actions: [TILE_ADD],
    tools: [SORT_TOOL],
    toolSets: [SHELF_TOOLS],
    permissions: [TILE_LIMIT_PERMISSION],
    tokens: TILES_TOKENS,
  }),
)

export default EX5

declare module "matomezu/catalog" {
  interface CapabilityTable {
    "ex5:stackable": true // cards can be stacked (an example of a capability only ex5 reads)
  }
  interface PageTypeTable {
    "ex5:shelf": typeof SHELF
  }
  interface ItemTable {
    "ex5:tiles": typeof TILES
  }
  interface ActionTable {
    "ex5:tile-add": typeof TILE_ADD
  }
  interface ToolTable {
    "ex5:sort": typeof SORT_TOOL
  }
  interface ToolSetTable {
    "ex5:shelf-tools": typeof SHELF_TOOLS
  }
  interface PermissionTable {
    "ex5:tile-limit": typeof TILE_LIMIT_PERMISSION
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
