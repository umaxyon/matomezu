// クエスチョン郵便の、サブミットしたあとのボタン: 控えがまだ無ければ出さず、問うた作業の種類が開き方を名乗っていればその作業へ、ほかは控えのダイアログ
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ANSWER_RECEIPT } from "../../../web/src/plugins/base"
import { QuestionMailActions } from "../../../web/src/plugins/base/answer-sheet/QuestionMailActions"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { StageScope } from "../../../web/src/ui/scope"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { YARD } from "../../backyard"
import { showFirstBook, worldRows } from "../../support"
import { fullProject } from "../../taskboard-fixtures"

afterEach(cleanup)

const AT = "2026-12-05T00:00:00.000Z"
const receipt = {
  id: "s1",
  book: "b1",
  title: "名前の決め",
  workroom: "r1",
  answers: {},
  sent: [],
  pages: [],
  openedAt: AT,
  submittedAt: AT,
}
const mail = {
  id: "m1",
  kind: "@matomezu/base:question-mail",
  props: { sheet: "s1", title: "名前の決め" },
  sentAt: AT,
} as never

const TICKET = "@matomezu/taskboard:ticket"
const PROJECT = "@matomezu/taskboard:project"
const ticket = {
  id: "t1",
  project: "p1",
  number: 7,
  name: "名前",
  body: "",
  lane: "todo",
  tags: [],
  priority: "medium",
  volume: "none",
  assignees: [],
  createdAt: AT,
  createdBy: { kind: "user" },
  updatedAt: AT,
}
// ブック b1 を、チケット t1 のワーカーブックとして置くバックヤード
const yard = {
  folderRole: "backyard",
  id: YARD,
  backyard: "@matomezu/base:tickets-history",
  lineup: [{ kind: "book", id: "b1", workKey: { subject: TICKET, id: "t1" } }],
}

function setup(receipts: Record<string, object>, ofTicket = false) {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  const rows = worldRows([])
  const folders = ofTicket ? [...rows.folders, yard] : rows.folders
  const work = ofTicket
    ? { [TICKET]: { t1: ticket }, [PROJECT]: { p1: fullProject({ id: "p1", name: "matomezu", prefix: "M-" }) } }
    : {}
  act(() => store.receive({ ...rows, folders, settings: {}, records: { [ANSWER_RECEIPT.id]: receipts, ...work } }, []))
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <StageScope stage="s1">
        <QuestionMailActions mail={mail} />
      </StageScope>
    </MatomezuProvider>,
  )
  return store
}

test("作業の無いワーカーブックの問いは［控えを見る］で、控えのダイアログを開く", () => {
  const store = setup({ s1: receipt })
  fireEvent.click(screen.getByRole("button", { name: "控えを見る" }))
  expect(store.state.getState().dialog).toMatchObject({ id: "@matomezu/base:answer-receipt", args: { receipt: "s1" } })
})

test("控えがまだ無ければ、ボタンを出さない", () => {
  setup({})
  expect(screen.queryAllByRole("button")).toEqual([])
})

test("チケットで問うた問いは、そのチケットへのボタンで、チケットを開く", () => {
  const store = setup({ s1: receipt }, true)
  fireEvent.click(screen.getByRole("button", { name: /^チケット「M-0007」へ/ }))
  const { screens } = store.state.getState().window
  expect(screens.find(s => s.def === "@matomezu/taskboard:ticket-screen")?.props).toEqual({ ticket: "t1" })
  expect(store.state.getState().dialog).toBeNull()
})
