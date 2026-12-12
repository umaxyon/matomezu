// Cases the types reject (check this project with tsc -p; if a @ts-expect-error line is not an error, the check fails)
import { BUILTIN_CONTROL_CENTER, BUILTIN_UI, createMatomezu } from "matomezu/testing"
import { kit } from "../kit"
import EX1_UI from "../ui"

const instance = createMatomezu({
  plugins: BUILTIN_UI,
  added: [EX1_UI],
  controlCenter: BUILTIN_CONTROL_CENTER,
})
instance.actions.command("s1", "ex1:lang", "ja")
// @ts-expect-error no argument passed to a command that needs one
instance.actions.command("s1", "ex1:lang")
// @ts-expect-error wrong argument type
instance.actions.command("s1", "ex1:lang", "de")
// @ts-expect-error unknown command
instance.actions.command("s1", "ex1:nope")
// @ts-expect-error forgot to pass ex1, which adds the types
createMatomezu({ plugins: BUILTIN_UI, controlCenter: BUILTIN_CONTROL_CENTER })
// @ts-expect-error default key with the wrong argument type
kit.defineKey({
  id: "bad-key",
  key: "Mod+K",
  command: "ex1:lang",
  scope: "global",
  args: "de",
  title: "switchToJapanese",
})
// @ts-expect-error a keybinding with args has no title (in the settings screen it cannot be told apart from other rows of the same command)
kit.defineKey({ id: "no-title-key", key: "Mod+K", command: "ex1:lang", scope: "global", args: "ja" })
kit.defineCommand({
  id: "arg",
  title: "sayHello",
  run: (_ctx, _a, _n: number) => {},
  when: () => true,
  // @ts-expect-error a command that takes arguments cannot go in a menu
  place: { menus: ["@matomezu/base:stage-menu"] },
})
kit.defineCommand({
  id: "anchor-arg",
  title: "sayHello",
  run: (_ctx, _a, _anchor: string) => {},
  when: () => true,
  place: { anchorMenu: true },
})
kit.defineCommand({
  id: "anchor-bad",
  title: "sayHello",
  run: (_ctx, _a, _n: number) => {},
  when: () => true,
  // @ts-expect-error a command that cannot take the anchor id (a string) cannot go in anchorMenu
  place: { anchorMenu: true },
})
kit.defineCommand({
  id: "lead-bad",
  title: "sayHello",
  run: (_ctx, _a, _n: number) => {},
  when: () => true,
  // @ts-expect-error a command that takes arguments cannot go in leadMenu
  place: { leadMenu: true },
})
const SHOWN = kit.definePluginStateOf<"on">()({ id: "shown", scope: "stage" })
kit.defineCommand({
  id: "state-in-when",
  title: "sayHello",
  run: (_ctx, a) => a.updatePluginState(SHOWN, now => now),
  // @ts-expect-error the contexts of when, enabled and active have no operation that changes plugin state (only updatePluginState, which run receives, changes it)
  when: ctx => ctx.updatePluginState(SHOWN, () => "on") === undefined,
  // @ts-expect-error enabled has none either
  enabled: ctx => ctx.setPluginState(SHOWN.id, null, 1) === undefined,
  active: ctx => ctx.pluginState(SHOWN) === "on",
})
