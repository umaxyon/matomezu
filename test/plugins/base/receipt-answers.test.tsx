// 控えの問いと答えのウィジェット ReceiptAnswers: 窓が後読みフィールドを持っていない間は「読み込み中」、届いたら答えを見せる
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, render, screen } from "@testing-library/react"
import { unheldRecordOf } from "../../../web/src/core/held-records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ANSWER_RECEIPT } from "../../../web/src/plugins/base"
import { QuestionMailMark } from "../../../web/src/plugins/base/answer-sheet/QuestionMailMark"
import { ReceiptAnswers } from "../../../web/src/plugins/base/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { worldRows } from "../../support"

afterEach(cleanup)

const AT = "2026-12-05T00:00:00.000Z"
const whole = {
  id: "s1",
  book: "b1",
  title: "名前の決め",
  workroom: "r1",
  answers: {},
  sent: [],
  // 今の定義と版の違う写し（名前だけを出す）
  pages: [
    {
      kind: "page",
      id: "q1",
      type: "@matomezu/question:question",
      title: "どちらにするか",
      paper: "@matomezu/base:a4",
      orientation: "portrait",
      defVersions: { "@matomezu/question:question": 99 },
    },
  ],
  openedAt: AT,
  submittedAt: AT,
}
const light = unheldRecordOf(ANSWER_RECEIPT.heldLater, whole)
const mail = { id: "m1", kind: "@matomezu/base:question-mail", props: { sheet: "s1", title: "x" }, sentAt: AT } as never

test("抜いた行には、問いの写し・送った答え・答えが無い", () => {
  expect(light).toEqual({
    id: "s1",
    book: "b1",
    title: "名前の決め",
    workroom: "r1",
    openedAt: AT,
    submittedAt: AT,
    unheld: true,
  })
})

test("中身が届くまで読み込み中と出し、届いたら問いを出す。描いている間だけ中身を頼む。郵便の印は抜いた行でも済み", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  const receive = (row: unknown) =>
    act(() =>
      store.receive({ ...worldRows([]), settings: {}, records: { [ANSWER_RECEIPT.id]: { s1: row } } } as never, []),
    )
  receive(light)
  const view = render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <QuestionMailMark mail={mail} />
      <ReceiptAnswers receipt="s1" />
    </MatomezuProvider>,
  )
  expect(screen.getByRole("status").textContent).toBe("読み込み中…")
  expect(screen.queryByText("問いが消えた")).toBeNull()
  expect(store.state.getState().askedRecords).toEqual([{ subject: ANSWER_RECEIPT.id, id: "s1" }])
  receive(whole)
  expect(screen.queryByRole("status")).toBeNull()
  expect(screen.getByText("どちらにするか")).toBeTruthy()
  view.unmount()
  expect(store.state.getState().askedRecords).toEqual([])
})
