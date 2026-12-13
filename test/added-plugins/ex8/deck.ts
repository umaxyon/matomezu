// The ex8 page type "deck": one page is a bundle of cards, and the card texts are kept in the page field `cards` (no items can be placed).
// It has its own presentation (cards), and the view lays out the cards without placing paper on the stage. A page has paper, and the print preview draws one page on one sheet of paper

import { type ExampleDef, PAGE_THEME, PAPER_IDS, z } from "matomezu"
import { kit } from "./kit"

// Theme type of the deck (added by this plugin. The deck uses only this type, so the selectable themes are the "all" themes and the chalkboard theme)
export const CARD_THEMES = kit.name("cards")

// Chalkboard: a theme of the deck theme type (it does not appear in books of other types, such as a drawing)
export const CHALK = kit.defineTheme({
  id: "chalk",
  title: "chalk",
  themeTypes: [CARD_THEMES],
  base: {
    surface: "#1f3b2d",
    paper: "#2b4c3a",
    "paper-line": "rgba(255, 255, 255, 0.15)",
    "paper-shadow": "rgba(0, 0, 0, 0.3)",
    text: "#f4f1e6",
    hint: "rgba(244, 241, 230, 0.6)",
    line: "#d8d3bf",
    fill: "#2b4c3a",
    accent: "#f2d16b",
  },
  palette: {
    primary: "#9cc8f2",
    secondary: "#d6b2f0",
    success: "#a8e0a0",
    warn: "#f2d16b",
    danger: "#f2a0a0",
    muted: "#c9c4b0",
  },
})

// Plugin states of the card presentation, per stage: the order of the cards (as written, or sorted) and the card selected by pressing (its position in the row).
// The order is a plugin state kept in the screen location (`DECK_ORDER`; restored after a reload), and the selected card is a plugin state that is not kept there (`DECK_PICKED`)
export const DECK_ORDERS = ["written", "sorted"] as const
export type DeckOrder = (typeof DECK_ORDERS)[number]

export const DECK_ORDER = kit.definePluginState({
  id: "order",
  scope: "stage",
  schema: z.enum(DECK_ORDERS),
  address: "replace",
  default: "written",
})

// The selected card (its position in the row; not kept in the screen location; none if nothing is selected)
export const DECK_PICKED = kit.definePluginStateOf<number>()({ id: "picked", scope: "stage" })

// The card presentation: it does not place paper on the stage (the view owns the drawing size and the scrolling)
export const CARDS = kit.definePresentation({ id: "cards", paper: false })

// Example (listed in the sample folder): a deck of fruit words. The words of the cards are looked up in the user's language
const FRUITS: ExampleDef = {
  id: kit.name("fruits"),
  title: kit.message("fruits"),
  whenToUse: kit.message("To learn words by theme"),
  aiDescription: "A deck of three fruit words.",
  content: t => ({
    paper: "@matomezu/base:a4",
    orientation: "portrait",
    cards: [t(kit.message("apple")), t(kit.message("orange")), t(kit.message("grape"))],
  }),
}

export const DECK = kit.definePageType({
  id: "deck",
  version: 1,
  title: "deck",
  examples: [FRUITS],
  duplicatesPages: true, // cards are only words and refer to no id, so the page can be duplicated
  grouping: "none",
  paper: { allowed: PAPER_IDS, default: "@matomezu/base:a4", orientation: "portrait" },
  fields: { cards: z.array(z.string()).describe("The cards' words, in order").optional() }, // without it there are no cards
  items: { allowed: [] },
  actions: {},
  theme: "@matomezu/base:standard",
  themeTypes: [CARD_THEMES],
  presentation: CARDS.id,
  tokens: [],
  settings: [PAGE_THEME.id],
})
