// OK 済みで、まだ作業が閉じていないクローズリクエスト: 受信トレイの行の印と、選んだ郵便の下の行の札が、どちらも OK と出す
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, render, screen } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { CLOSE_REQUEST, type CloseRequest } from "../../../web/src/plugins/base/close-request"
import { CloseRequestActions } from "../../../web/src/plugins/base/close-request/CloseRequestActions"
import { CloseRequestMark } from "../../../web/src/plugins/base/close-request/CloseRequestMark"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { StageScope } from "../../../web/src/ui/scope"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { showFirstBook, worldRows } from "../../support"

afterEach(cleanup)

const AT = "2026-12-22T00:00:00.000Z"
const okayed: CloseRequest = {
  id: "q1",
  workroom: "r1",
  work: { subject: "@matomezu/taskboard:ticket", id: "t1" },
  state: "okayed",
  afterOk: "ai-closes",
  mail: "m1",
  openedAt: AT,
  okayedAt: AT,
}
const mail = {
  id: "m1",
  kind: "@matomezu/base:close-request-mail",
  props: { request: "q1", title: "T-0001 済み", body: "" },
  sentAt: AT,
} as never

test("OK 済みは、行の印も札も OK と出し、取り下げとは出さない", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  act(() => store.receive({ ...worldRows([]), settings: {}, records: { [CLOSE_REQUEST.id]: { q1: okayed } } }, []))
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <StageScope stage="s1">
        <div data-testid="mark">
          <CloseRequestMark mail={mail} />
        </div>
        <div data-testid="letter">
          <CloseRequestActions mail={mail} />
        </div>
      </StageScope>
    </MatomezuProvider>,
  )
  expect(screen.getByTestId("mark").textContent).toBe("OK")
  expect(screen.getByTestId("letter").textContent).toContain("OK")
  expect(screen.queryByText(/取り下げ/)).toBeNull()
})
