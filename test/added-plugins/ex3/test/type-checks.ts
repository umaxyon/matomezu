// Cases the types reject (check this project with tsc -p; if a @ts-expect-error line is not an error, the check fails)
import { createBookIn } from "matomezu"
import { BUILTIN_CONTROL_CENTER, BUILTIN_UI, createMatomezu } from "matomezu/testing"
import EX3_UI from "../ui"

const instance = createMatomezu({
  plugins: BUILTIN_UI,
  added: [EX3_UI],
  controlCenter: BUILTIN_CONTROL_CENTER,
})
createBookIn(instance, "s1", { title: "ボード", page: { type: "ex3:board" } })
// @ts-expect-error unknown command
instance.actions.command("s1", "ex3:nope")
// @ts-expect-error forgot to pass ex3, which adds the types
createMatomezu({ plugins: BUILTIN_UI, controlCenter: BUILTIN_CONTROL_CENTER })
