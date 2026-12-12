// Weight in ex6: an action that adds up the weights of the shapes on a page. The weight of a shape is asked of the method (`kit.name("weight")`) on the shape's definition object in the catalog
// (added to the extension point by the integration point ex6-spec of ex6). A shape that does not answer counts as 0

import type {} from "ex6-spec"
import { shapesOf, z } from "matomezu"
import { kit } from "./kit"

// Total weight of the shapes on the page
export const PAGE_WEIGHT = kit.defineAction({
  id: "page-weight",
  attach: { pages: true },
  title: "pageWeight",
  aiDescription:
    "Sum the weight of the shapes on the page (shapes that do not tell their weight count as 0). Returns the sum.",
  target: "page",
  args: z.strictObject({}),
  permissionScope: "page",
  run: (page, _args, ctx) => {
    let weight = 0
    for (const shape of shapesOf(page)) {
      const def = ctx.catalog.items.get(shape.item)
      if (def?.kind === "shape") weight += def[kit.name("weight")]?.(shape) ?? 0
    }
    return { next: page, result: { weight } }
  },
})
