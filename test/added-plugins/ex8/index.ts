// ex8: an added plugin with its own presentation (`definePresentation`), its own theme type (deck) and its theme (chalkboard). It connects the presentation view and the view that draws one print section in the print preview (`printSheet`) (ui.tsx).
// The order of the view is declared as a plugin state kept in the screen location (`definePluginState`), so it is restored after a reload
import { definePlugin } from "matomezu"
import { CARDS, CHALK, DECK, DECK_ORDER, DECK_PICKED } from "./deck"
import { kit } from "./kit"

export const EX8 = definePlugin(
  kit.plugin({ pageTypes: [DECK], presentations: [CARDS], themes: [CHALK], pluginStates: [DECK_ORDER, DECK_PICKED] }),
)

export default EX8

declare module "matomezu/catalog" {
  interface PageTypeTable {
    "ex8:deck": typeof DECK
  }
  interface PluginStateTable {
    "ex8:order": typeof DECK_ORDER
    "ex8:picked": typeof DECK_PICKED
  }
  interface PresentationTable {
    "ex8:cards": typeof CARDS
  }
  interface ThemeTable {
    "ex8:chalk": typeof CHALK
  }
  interface ThemeTypeTable {
    "ex8:cards": true // theme type of the deck (added by this plugin)
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
