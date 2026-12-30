// ［ボードで見る］を押せるか: 開いているプロジェクトのチケットなら押せ、プロジェクトを閉じると押せない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { useBoardVisit } from "../../../web/src/plugins/taskboard/board/useBoardVisit"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { SAMPLE_BOOKS } from "../../sample-books"

afterEach(cleanup)

test("閉じたプロジェクトのチケットでは押せない", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, plugins: BUILTIN_UI, books: SAMPLE_BOOKS })
  const perform = store.actions.perform as (id: string, args: unknown, on?: unknown) => { result?: unknown }
  const { project, lanes } = perform("@matomezu/taskboard:project-add", { name: "P", prefix: "P-" }).result as {
    project: string
    lanes: { id: string }[]
  }
  const lane = lanes[0]?.id
  const { ticket } = perform("@matomezu/taskboard:ticket-add", { project, name: "t", lane }).result as {
    ticket: string
  }
  const { result } = renderHook(() => useBoardVisit("w1", ticket, project), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
        {children}
      </MatomezuProvider>
    ),
  })
  expect(result.current.can).toBe(true)
  act(() => void perform("@matomezu/taskboard:project-close", {}, { record: project }))
  expect(result.current.can).toBe(false)
})
