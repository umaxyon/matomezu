// The ex7 shape "crate": it has the weight of its load (`load`) and answers the weight method "ex6:weight" of ex6.
// Once ex6-spec is read for types only (index.ts), "ex6:weight" can be written on the shape's definition object (added to the extension point by ex6-spec)

import { z } from "matomezu"
import { kit } from "./kit"

export const CRATE = kit.defineShape({
  id: "crate",
  kind: "shape",
  version: 1,
  title: "crate",
  capabilities: ["resizable"],
  toolbox: true,
  props: z.strictObject({ load: z.number().min(0).default(0) }),
  size: { w: 80, h: 60 },
  tokens: [],
  "ex6:weight": item => item.props.load,
})

// Yard: a page type that places crates
export const YARD = kit.definePageType({
  id: "yard",
  version: 1,
  title: "yard",
  grouping: "none",
  paper: { allowed: ["@matomezu/base:a4"], default: "@matomezu/base:a4", orientation: "landscape" },
  items: { allowed: [kit.name("crate")] },
  actions: {},
  theme: "@matomezu/base:standard",
  themeTypes: ["@matomezu/base:diagram"],
  presentation: "@matomezu/paper:paper",
  tokens: [],
  tools: "@matomezu/paper:paper",
})
