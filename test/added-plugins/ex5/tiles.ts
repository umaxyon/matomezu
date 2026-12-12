// The ex5 shape "tile": a container that lays out colored cards (`tiles`). It has no text (no `captionProp`).
// Its props have its own `theme` (color tone of the cards) and `caption` (name of the card row; not edited); the content field is `tiles`, not `children`

import { findPage, NO_PAGE, z } from "matomezu"
import { kit } from "./kit"

const TILES_SIZE = { w: 160, h: 96 }

export const TILES = kit.defineShape({
  id: "tiles",
  kind: "shape",
  version: 1,
  title: "tiles",
  capabilities: ["resizable", kit.name("stackable")], // a capability added by this plugin (`CapabilityTable` in index.ts)
  toolbox: true,
  props: z.strictObject({
    theme: z.enum(["warm", "cool"]).default("warm"), // color tone of the cards (not a per-shape theme, so `themeProp` is not written)
    caption: z.string().default(""),
  }),
  content: { tiles: z.array(z.strictObject({ id: z.string().min(1), color: z.string() })) },
  size: TILES_SIZE,
  min: { w: 80, h: 48 },
  tokens: [], // the theme keys belong to the plugin (index.ts; an example shared by several items)
})

// Theme keys of the tile (owned by the plugin; ids are written in the long form with `kit.name`)
export const TILES_TOKENS = [{ id: kit.name("tiles-fill"), fallback: "fill" }] as const

// Adds one card to a tile
export const TILE_ADD = kit.defineAction({
  id: "tile-add",
  attach: { items: [kit.name("tiles")] },
  title: "addTile",
  aiDescription: "Add a tile of color (#rrggbb) at the end of the item (an ex5:tiles). Returns the tile's id.",
  target: "page",
  args: z.strictObject({ item: z.string().min(1), color: z.string() }),
  permissionScope: { item: "item" },
  run: (page, args, ctx) => {
    const item = page.items?.find(i => i.id === args.item)
    if (item?.item !== TILES.id) return { declined: "item is not tiles on the page" }
    const id = ctx.newId()
    const tiles = [...(item.tiles ?? []), { id, color: args.color }]
    const items = page.items?.map(i => (i === item ? { ...item, tiles } : i))
    return { next: { ...page, items }, result: { tile: id } }
  },
})

// Limit on the number of cards (an example of its own permission step): when a page has `TILE_LIMIT` cards, adding cards to that page is refused.
// Before an action runs, only this plugin's own action is stopped. After it runs, any action that pushes the page over the limit is stopped
const TILE_LIMIT = 6
type TilesPage = { id: string; items?: readonly { tiles?: readonly unknown[] }[] }
const tilesOn = (page: TilesPage | undefined) => (page?.items ?? []).reduce((n, i) => n + (i.tiles?.length ?? 0), 0)

export const TILE_LIMIT_PERMISSION = kit.definePermission({
  id: "tile-limit",
  title: "tileLimit",
  aiDescription: `a page can hold at most ${TILE_LIMIT} tiles; make a new page for more`,
  denies: q => q.kind === "page" && q.action.id === TILE_ADD.id && tilesOn(q.page as TilesPage) >= TILE_LIMIT,
  // Other actions that add cards are also stopped by the change they make (a changed page whose cards exceed the limit does not keep the rule)
  keeps: c => {
    if (c.kind !== "folder" || !c.after) return true
    const after = c.after
    return c.changes.pages.every(p => {
      const at = findPage(after, p.id)
      return at === NO_PAGE || tilesOn(at.page as TilesPage) <= TILE_LIMIT
    })
  },
})

// The sort tool (an example of its own tool; it neither moves paper by dragging nor places anything), and the shelf tool set that puts it between the built-in select and hand tools
export const SORT_TOOL = kit.defineTool({ id: "sort", title: "sortTool" })
export const SHELF_TOOLS = kit.defineToolSet({
  id: "shelf-tools",
  tools: ["@matomezu/base:select", kit.name("sort"), "@matomezu/base:hand"],
  places: "@matomezu/base:select",
})

// Shelf diagram: a page type that places tiles and the built-in box
export const SHELF = kit.definePageType({
  id: "shelf",
  version: 1,
  title: "shelf",
  grouping: "none",
  paper: { allowed: ["@matomezu/base:a4"], default: "@matomezu/base:a4", orientation: "landscape" },
  items: {
    allowed: [kit.name("tiles"), "@matomezu/box:shape-box"],
  },
  actions: {},
  theme: "@matomezu/base:standard",
  themeTypes: ["@matomezu/base:diagram"],
  presentation: "@matomezu/paper:paper",
  tokens: [],
  tools: kit.name("shelf-tools"),
  settings: ["@matomezu/base:page-theme"],
})
