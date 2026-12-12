// Page type "flow" of ex2: it has its own shape (decision diamond), setting (flow direction) and action, and
// selects the built-in presentation (paper), box, line and line settings by id

import { type ShapeAddArgs, type ShapeEditArgs, z } from "matomezu"
import { kit } from "./kit"

export const DIAMOND_ADD_DIALOG = kit.defineDialogWith<ShapeAddArgs>()({ id: "diamond-add", title: "addDecision" })
export const DIAMOND_EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "diamond-edit",
  title: "editDecision",
  edits: a => [a.item],
})

const DIAMOND_SIZE = { w: 96, h: 64 }

// Decision diamond: has a caption and an answer (yes, no, not yet). Its size is the w and h given when placed (or the definition size if none)
export const DIAMOND = kit.defineShape({
  id: "diamond",
  kind: "shape",
  version: 1,
  title: "decision",
  capabilities: ["connectable", "resizable"],
  captionProp: "caption",
  toolbox: true,
  props: z.strictObject({ caption: z.string().default(""), answer: z.enum(["yes", "no"]).optional() }),
  size: DIAMOND_SIZE,
  min: DIAMOND_SIZE,
  dialogs: { add: DIAMOND_ADD_DIALOG.id, edit: DIAMOND_EDIT_DIALOG.id },
  tokens: [{ id: "diamond-fill", fallback: "fill" }],
})

// Answer a decision: change the answer of a decision diamond on the page. Refused for any other item
export const ANSWER = kit.defineAction({
  id: "diamond-answer",
  attach: { items: [kit.name("diamond")] }, // usable on page types that can hold the decision diamond
  title: "answerDecision",
  aiDescription:
    "Answer a decision (an item ex2/diamond) on a page: answer is yes or no. Refused when the item is not a decision on the page.",
  target: "page",
  args: z.strictObject({ item: z.string().min(1), answer: z.enum(["yes", "no"]) }),
  permissionScope: { item: "item" },
  run: (page, args) => {
    const item = page.items?.find(i => i.id === args.item)
    if (item?.item !== DIAMOND.id) return { declined: "item is not a decision on the page" }
    const items = page.items?.map(i => (i === item ? { ...item, props: { ...item.props, answer: args.answer } } : i))
    return { next: { ...page, items }, result: {} }
  },
})

export const FLOW_DIRECTIONS = ["down", "right"] as const

// Flow direction (kept in the book)
export const FLOW_DIRECTION = kit.defineSetting({
  id: "flow-direction",
  holder: "page",
  title: "flowDirection",
  schema: z.enum(FLOW_DIRECTIONS),
  default: "down",
})

export const FLOW = kit.definePageType({
  id: "flow",
  version: 1,
  title: "flow",
  grouping: "none",
  paper: { allowed: ["@matomezu/base:a4"], default: "@matomezu/base:a4", orientation: "portrait" },
  items: {
    allowed: [DIAMOND.id, "@matomezu/box:shape-box", "@matomezu/line:connector-line"],
  },
  actions: {}, // The actions to use come with the selected items, presentation and page (its own decision action comes with the diamond)
  theme: "@matomezu/base:standard",
  themeTypes: ["@matomezu/base:diagram"],
  presentation: "@matomezu/paper:paper",
  tokens: [],
  tools: "@matomezu/paper:paper",
  settings: ["@matomezu/base:page-theme", "@matomezu/line:line-route", FLOW_DIRECTION.id],
})
