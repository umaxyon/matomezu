// 控えの問いと答えのコンポーネント ReceiptAnswers: 窓が後読みフィールドを持っていない間は「読み込み中」、届いたら答えを見せる
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, render, screen } from "@testing-library/react"
import type { SubjectDef } from "../../../web/src/core/def/subject"
import { unheldRecordOf } from "../../../web/src/core/held-records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ANSWER_RECEIPT } from "../../../web/src/plugins/base"
import { QuestionMailMark } from "../../../web/src/plugins/base/answer-sheet/QuestionMailMark"
import { ReceiptDialog } from "../../../web/src/plugins/base/answer-sheet/ReceiptDialog"
import { ReceiptAnswers } from "../../../web/src/plugins/base/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { DialogViewScope } from "../../../web/src/ui/dialog-view-scope"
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

test("控えの索引キー・指す先・AI に見せる 1 行は、抜いた行でも同じ（後読みフィールドを読まない）", () => {
  const def = ANSWER_RECEIPT as unknown as SubjectDef
  const read = (row: unknown) => [
    Object.values(def.keys ?? {}).map(k => k.of(row as never)),
    def.refers?.(row as never),
    def.aiBrief?.(row as never, undefined as never),
  ]
  expect(read(light)).toEqual(read(whole))
  // 足したら、ここで抜いた行でも同じかを確かめる
  expect([def.check, def.annotations, def.boundRecords]).toEqual([undefined, undefined, undefined])
})

test("問いと答えだけが形に合わない控えは、ダイアログを閉じずに読めない旨を出し、頼み直しを繰り返さず持ち続ける", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  const receive = (row: unknown) =>
    act(() =>
      store.receive({ ...worldRows([]), settings: {}, records: { [ANSWER_RECEIPT.id]: { s1: row } } } as never, []),
    )
  receive(light)
  let closed = 0
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <DialogViewScope>
        <ReceiptDialog args={{ receipt: "s1" }} onClose={() => closed++} />
      </DialogViewScope>
    </MatomezuProvider>,
  )
  receive({ ...whole, answers: "broken" })
  expect(screen.queryByRole("status")).toBeNull()
  expect(screen.getByText("問いと答えを読めません")).toBeTruthy()
  expect(closed).toBe(0)
  expect(store.state.getState().askedRecords).toEqual([{ subject: ANSWER_RECEIPT.id, id: "s1" }])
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
