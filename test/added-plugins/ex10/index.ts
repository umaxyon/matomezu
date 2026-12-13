// ex10: an added plugin that declares a plugin state (definePluginState) kept in the address (address is push), in a scope not bound to the stage (scope is window).
// The value goes into the address (URL) and comes back after a reload, and each change is pushed onto the browser history (address is push), so Back returns to the previous value. It is not bound to the stage
import { definePlugin, z } from "matomezu"
import { kit } from "./kit"

// The tab shown without binding to the stage. The declaring side decides (push)
export const EX10_TAB = kit.definePluginState({
  id: "tab",
  scope: "window",
  schema: z.enum(["one", "two"]),
  address: "push",
  default: "one",
})

export const EX10 = definePlugin(kit.plugin({ pluginStates: [EX10_TAB] }))

export default EX10

declare module "matomezu/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface PluginStateTable {
    "ex10:tab": typeof EX10_TAB
  }
}
