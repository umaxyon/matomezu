// Cases that the types reject (check this project with `tsc -p`; if a `@ts-expect-error` line is not an error, the check fails)
import { definePluginUi } from "matomezu/ui"
import { EX8 } from ".."
import { CARDS } from "../deck"

// @ts-expect-error the view of its own presentation is not connected
definePluginUi(EX8, { presentationViews: {} })
definePluginUi(EX8, {
  presentationViews: {
    [CARDS.id]: {
      view: () => null,
      // @ts-expect-error the view of one print section receives the position of the section (`column`) as a number
      printSheet: ({ column }: { column: string }) => column,
    },
  },
})
