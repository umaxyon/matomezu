// ex12: a sample added plugin that adds a screen arrangement (defineScreenArrangement). It shows all open screens stacked vertically (scrolling if they do not fit).
// The height of each screen is kept in a screen-scoped plugin state (it goes away when the screen is closed, and goes into the address). It shows no bottom row.
// Naming the screens to stack by id is possible only inside the screen arrangement's widget (useArrangedScreens, ScreenView).
// It also has one screen definition of its own (defineScreen; the value passed is the label), and any number of screens can be opened from it
import { definePlugin, z } from "matomezu"
import { kit } from "./kit"

// Show all open screens (the current screen is the one pressed)
export const EX12_STACK = kit.defineScreenArrangement({
  id: "stack",
  title: "stack",
  shown: screens => screens.map(s => s.id),
})

// Height of one screen (px; the default height if unset)
const EX12_DEFAULT_HEIGHT = 240

export const EX12_HEIGHT = kit.definePluginState({
  id: "height",
  scope: "screen",
  schema: z.number().int().min(80).max(2000),
  address: "replace",
  default: EX12_DEFAULT_HEIGHT,
})

// Number of panels added (window scope; used for the number in a panel's label)
export const EX12_ADDED = kit.definePluginStateOf<number>()({ id: "added", scope: "window", default: 0 })

// A screen that only shows a label
export const EX12_PANEL = kit.defineScreen({
  id: "panel",
  title: "panel",
  props: z.strictObject({ label: z.string().min(1) }),
})

export const EX12 = definePlugin(
  kit.plugin({ screenArrangements: [EX12_STACK], screens: [EX12_PANEL], pluginStates: [EX12_HEIGHT, EX12_ADDED] }),
)

export default EX12

declare module "matomezu/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface ScreenArrangementTable {
    "ex12:stack": typeof EX12_STACK
  }
  interface ScreenTable {
    "ex12:panel": typeof EX12_PANEL
  }
  interface PluginStateTable {
    "ex12:height": typeof EX12_HEIGHT
    "ex12:added": typeof EX12_ADDED
  }
}
