// 処理中の表示（base の busy-host）: 結果を待つ間だけ輪を出す。常駐とのつながりが切れたままなら出さない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, screen } from "@testing-library/react"
import { BUSY_MESSAGES } from "../../../web/src/plugins/base/busy-host/messages"
import { renderScreen } from "../../screen"

afterEach(cleanup)

test("処理中の間だけ、輪を出す。つながりが切れたままなら出さない", () => {
  const store = renderScreen({ books: [] })
  const ring = () => screen.queryByRole("status", { name: BUSY_MESSAGES.Processing.ja })
  expect(ring()).toBeNull()
  act(() => store.state.setState({ busy: true }))
  expect(ring()).not.toBeNull()
  act(() => store.state.setState({ offline: true }))
  expect(ring()).toBeNull()
  act(() => store.state.setState({ offline: false, busy: false }))
  expect(ring()).toBeNull()
})
