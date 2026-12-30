// 処理中の表示（base の busy-host）: 計算が終わるまで輪を出す。常駐とのつながりが切れたままなら出さない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, screen } from "@testing-library/react"
import { BUSY_MESSAGES } from "../../../web/src/plugins/base/busy-host/messages"
import { NEST_BOX } from "../../boxes"
import { renderScreen } from "../../screen"

afterEach(cleanup)

test("処理中の間だけ、輪を出す。つながりが切れたままなら出さない", () => {
  const paints: (() => void)[] = []
  const store = renderScreen({ afterPaint: run => void paints.push(run) })
  const ring = () => screen.queryByRole("status", { name: BUSY_MESSAGES.Processing.ja })
  act(() => {
    const placed = store.actions.perform(
      "@matomezu/paper:item-place",
      { item: NEST_BOX, at: { x: 0, y: 0 } },
      { page: "p1" },
    )
    if (!placed.ok) throw new Error(placed.reason)
    store.actions.select("s1", [(placed.result as { item: string }).item])
  })
  expect(ring()).toBeNull()
  act(() => void store.actions.command("s1", "@matomezu/paper:paper-duplicate"))
  expect(ring()).not.toBeNull()
  act(() => store.setOffline(true))
  expect(ring()).toBeNull()
  act(() => store.setOffline(false))
  expect(ring()).not.toBeNull()
  act(() => {
    for (const run of paints.splice(0)) run()
  })
  expect(ring()).toBeNull()
})
