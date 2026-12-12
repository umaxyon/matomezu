// Integration point of ex6: adds the method that ex6 asks shapes to answer to the extension point of the definition object (types only; no logic).
// Both ex6 and the plugin that answers it (ex7) read this for types only. The name is "ex6:weight", prefixed with the id of ex6
import type { ShapeData } from "matomezu"

declare module "matomezu/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    "ex6:weight"?(item: D): number // weight of the placed shape (0 or more)
  }
}
