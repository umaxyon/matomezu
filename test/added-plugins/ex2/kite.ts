// Kite shape: built by passing the art (SVG parts and fills) to the base helper defineArt. It has the capability @matomezu/base:art, so
// it can be placed on a drawing that selects it by that mark, and in the shape panel it is listed after the built-in art (a flowchart selects by id, so it cannot be placed there).
// Colors use the theme keys of base shapes named by the helper (borrowedTokens), so it is painted like the built-in art
import { defineArt } from "matomezu"
import { kit } from "./kit"

export const KITE = defineArt(kit, "kite", "kite", {
  size: { w: 40, h: 52 },
  parts: [
    ["body", "path", { d: "M20 2 36 20 20 38 4 20Z" }],
    ["light", "path", { d: "M20 2 36 20H4Z" }],
    ["line", "path", { d: "M20 2V38M4 20H36M20 38C14 44 26 46 20 50" }],
  ],
})
