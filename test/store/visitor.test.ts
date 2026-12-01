// ビジターの窓（actor がビジターの store）は、アクションを行えず、行えるかの問い（コマンドの押せるか）も、ビジターとして答える
import { expect, test } from "bun:test"
import { VISITOR } from "../../web/src/core/actor"
import { isEnabled } from "../../web/src/store/commands"
import { newStore } from "../support"

test("ビジターの窓の store は、アクションを断り（理由は visitor）、状態は変えない", () => {
  const store = newStore({ actor: VISITOR })
  const before = store.state.getState()
  expect(before.actor).toEqual(VISITOR)
  expect(store.actions.perform("@matomezu/base:book-create", { title: "新しい本" })).toMatchObject({
    ok: false,
    reason: "not-allowed",
    because: "visitor",
  })
  expect(store.state.getState().folders).toBe(before.folders)
})

test("ビジターの窓では、アクションを行うコマンドは押せない（利用者の窓では押せる）", () => {
  const enabled = (store: ReturnType<typeof newStore>) =>
    isEnabled(store, store.state.getState(), "s1", "@matomezu/base:page-new")
  expect(enabled(newStore())).toBe(true)
  expect(enabled(newStore({ actor: VISITOR }))).toBe(false)
})
