// Second connector of ex4, "relation": joins shapes with a dotted line. It can be drawn on the same page as the built-in line.
// It has neither tidy nor holds (to see what happens when an end shape is deleted)

import { shapesOf, z } from "matomezu"
import { kit } from "./kit"

export const RELATION = kit.defineConnector({
  id: "relation",
  kind: "connector",
  version: 1,
  title: "relation",
  capabilities: [],
  toolbox: false,
  props: z.strictObject({ note: z.string().optional() }),
  tokens: [{ id: "relation-stroke", fallback: "text" }],
})

// Join shapes `from` and `to` with a relation line. Both ends are shapes on the same page
export const RELATE = kit.defineAction({
  id: "relate",
  attach: { items: [kit.name("relation")] },
  title: "relate",
  aiDescription: "Join the items from and to (shapes on the same page) with a dotted relation line. Returns its id.",
  target: "page",
  args: z.strictObject({ from: z.string().min(1), to: z.string().min(1) }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const shapes = new Set(shapesOf(page).map(s => s.id))
    if (!shapes.has(args.from)) return { declined: "from is not a shape on the page" }
    if (!shapes.has(args.to)) return { declined: "to is not a shape on the page" }
    const id = ctx.newId()
    const items = [...(page.items ?? []), { id, item: RELATION.id, from: args.from, to: args.to, props: {} }]
    return { next: { ...page, items }, result: { relation: id } }
  },
})

// Map: a type that adds the relation line to the built-in box and line. The relation line is selected first (so it becomes the outside of the connector views)
export const MAP = kit.definePageType({
  id: "map",
  version: 1,
  title: "map",
  grouping: "none",
  paper: { allowed: ["@matomezu/base:a4"], default: "@matomezu/base:a4", orientation: "landscape" },
  items: {
    allowed: [kit.name("relation"), "@matomezu/box:shape-box", "@matomezu/line:connector-line"],
  },
  actions: {},
  theme: "@matomezu/base:standard",
  themeTypes: ["@matomezu/base:diagram"],
  presentation: "@matomezu/paper:paper",
  tokens: [],
  tools: "@matomezu/paper:paper",
  settings: [],
})
