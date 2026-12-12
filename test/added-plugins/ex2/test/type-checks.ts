// Cases the types reject (check this project with tsc -p; if a @ts-expect-error line is not an error, the check fails)

import { BUILTIN_CONTROL_CENTER, BUILTIN_UI, createMatomezu } from "matomezu/testing"
import { definePluginUi } from "matomezu/ui"
import { EX2 } from ".."
import EX2_UI from "../ui"

const instance = createMatomezu({
  plugins: BUILTIN_UI,
  added: [EX2_UI],
  controlCenter: BUILTIN_CONTROL_CENTER,
})
// @ts-expect-error wrong argument shape for its own action
instance.actions.perform("ex2:diamond-answer", { item: "i", answer: "maybe" }, { page: "p" })
// @ts-expect-error forgot to pass ex2, which adds the types
createMatomezu({ plugins: BUILTIN_UI, controlCenter: BUILTIN_CONTROL_CENTER })
// @ts-expect-error forgot to wire the view of the decision diamond
definePluginUi(EX2, {
  settingViews: { "ex2:flow-direction": { control: () => null } },
  dialogViews: { "ex2:diamond-add": () => null, "ex2:diamond-edit": () => null, "ex2:kite-add": () => null },
})
