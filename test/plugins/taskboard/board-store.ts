// 利用者の操作は保存し、権限などを試す操作は保存しない
import type { Actor } from "../../../web/src/core/actor"
import { performIn } from "../../../web/src/core/perform-world"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { CORE_CATALOG, newStore } from "../../support"

export type Done = {
  ok: boolean
  reason?: string
  result?: Record<string, unknown>
  records?: readonly { record: Record<string, unknown> }[]
}
type On = { record: string }
const A = (id: string) => `@matomezu/taskboard:${id}`

export function boardStore(today: string) {
  const store = newStore()
  const perform = store.actions.perform as unknown as (id: string, args: unknown, on?: On) => Done
  const user = (action: string, args: unknown, on?: On) => perform(A(action), args, on)
  const run = (actor: Actor, action: string, args: unknown, on?: On) => {
    const { settings, records, counters } = store.state.getState()
    const world = { pages: {}, folders: {}, settings, annotations: {}, records, counters }
    return performIn(world, A(action), args, on, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => `n${Math.random()}`,
      now: `${today}T00:00:00.000Z`,
      today,
      actor,
    }) as unknown as Done
  }
  return { store, perform, user, run }
}
