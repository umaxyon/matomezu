// Page type "board" of ex3: it has its own shape (star), paper (square), setting (grid) and theme (mint), and selects the built-in presentation (paper), list and line by id.
// Other page types can select the theme by id, and the user chooses the skin in settings

import { type ShapeAddArgs, type ShapeEditArgs, z } from "matomezu"
import { kit } from "./kit"

export const STAR_ADD_DIALOG = kit.defineDialogWith<ShapeAddArgs>()({ id: "star-add", title: "addStar" })
export const STAR_EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "star-edit",
  title: "editStar",
  edits: a => [a.item],
})

const STAR_SIZE = { w: 72, h: 72 }

// Star: has a caption and a number of points. Its size is not changed
export const STAR = kit.defineShape({
  id: "star",
  kind: "shape",
  version: 1,
  title: "star",
  capabilities: ["connectable"],
  captionProp: "caption",
  toolbox: true,
  props: z.strictObject({ caption: z.string().default(""), points: z.number().int().min(3).max(12).default(5) }),
  size: STAR_SIZE,
  min: STAR_SIZE,
  dialogs: { add: STAR_ADD_DIALOG.id, edit: STAR_EDIT_DIALOG.id },
  tokens: [{ id: "star-fill", fallback: "accent" }],
})

// Square paper (width and height are equal, so orientation does not affect the look)
export const SQUARE = kit.definePaper({ id: "square", title: "square", size: { w: 640, h: 640 } })

// Whether to show the grid (kept in the book)
export const GRID = kit.defineSetting({
  id: "board-grid",
  holder: "page",
  title: "grid",
  schema: z.boolean(),
  default: false,
})

// Theme of the diagram theme type (also usable for diagram books of types by other authors)
export const MINT = kit.defineTheme({
  id: "mint",
  title: "mint",
  themeTypes: ["@matomezu/base:diagram"],
  base: {
    surface: "#eef7f3",
    paper: "#fbfffd",
    "paper-line": "rgba(0, 80, 60, 0.15)",
    "paper-shadow": "rgba(0, 60, 40, 0.18)",
    text: "#123b30",
    hint: "rgba(18, 59, 48, 0.55)",
    line: "#2f6f5e",
    fill: "#ffffff",
    accent: "#13a07a",
  },
  palette: {
    primary: "#13a07a",
    secondary: "#3b82f6",
    success: "#22c55e",
    warn: "#eab308",
    danger: "#ef4444",
    muted: "#64748b",
  },
  tokens: { "star-fill": "#ffd34d" },
})

// Night skin (colors and shapes of the matomezu chrome; it does not affect book contents)
export const NIGHT = kit.defineSkin({
  id: "night",
  title: "night",
  scheme: "dark",
  tokens: {
    recess: "#070b17",
    stage: "#0b1020",
    "stage-grid": "rgba(255, 255, 255, 0.04)",
    surface: "#111833",
    "surface-muted": "#0e1429",
    "surface-strong": "#1b2447",
    "surface-raised": "#18214a",
    bubble: "#2a2f52",
    "shadow-1": "0 0 10px rgb(0 0 0 / 0.5)",
    "shadow-2": "0 4px 12px rgb(0 0 0 / 0.55)",
    "shadow-3": "0 12px 36px rgb(0 0 0 / 0.65)",
    border: "rgba(255, 255, 255, 0.1)",
    "border-medium": "rgba(255, 255, 255, 0.16)",
    "border-strong": "rgba(255, 255, 255, 0.22)",
    text: "#dbe4ff",
    "text-muted": "rgba(219, 228, 255, 0.55)",
    "text-disabled": "rgba(219, 228, 255, 0.3)",
    btn: "#232d57",
    "btn-hover": "#2f3b70",
    accent: "#7aa2ff",
    "accent-subtle": "#1d2a55",
    "on-accent": "#0b1020",
    danger: "#ff8a8a",
    warn: "#ffcc66",
    info: "#7aa2ff",
    success: "#6fd39a",
    font: 'system-ui, "Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif',
  },
  palette: { primary: "#7aa2ff" }, // The representative chrome colors can be overridden per role (roles left out use the dark skin default)
})

export const BOARD = kit.definePageType({
  id: "board",
  version: 1,
  title: "board",
  grouping: "none",
  paper: {
    allowed: [SQUARE.id, "@matomezu/base:a4"],
    default: SQUARE.id,
    orientation: "portrait",
  },
  items: {
    allowed: [STAR.id, "@matomezu/list:shape-list", "@matomezu/line:connector-line"],
  },
  actions: {}, // The actions to use come with the selected items, presentation and page
  theme: MINT.id,
  themeTypes: ["@matomezu/base:diagram"],
  presentation: "@matomezu/paper:paper",
  tokens: [],
  tools: "@matomezu/paper:paper",
  settings: ["@matomezu/base:page-theme", GRID.id],
})
