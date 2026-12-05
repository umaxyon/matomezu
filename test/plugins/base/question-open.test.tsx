// クエスチョン郵便の、サブミットしたあとのボタン: 控えがまだ無ければ出さず、問うた作業の種類が開き方を名乗っていればその作業へ、ほかは控えのダイアログ。
// 開き方は、置いた並びのうち作業の種類を forKind に持つ最初の物
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ANSWER_RECEIPT } from "../../../web/src/plugins/base"
import { QuestionMailActions } from "../../../web/src/plugins/base/answer-sheet/QuestionMailActions"
import { questionMailWay, questionOpenerOf } from "../../../web/src/plugins/base/question-open/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { StageScope } from "../../../web/src/ui/scope"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { showFirstBook, worldRows } from "../../support"

afterEach(cleanup)

test("控えが無ければ出さず、作業の開き方があればその作業へ、無ければ控えのダイアログ", () => {
  expect(questionMailWay(false, true)).toBe("none")
  expect(questionMailWay(true, true)).toBe("work")
  expect(questionMailWay(true, false)).toBe("receipt")
})

test("開き方は、置いた並びのうち種類を forKind に持つ最初の物（開き方の無い物と、並びに無い物は引かない）", () => {
  const a = { useOpen: () => () => "opened" as const }
  const b = { useOpen: () => () => "opened" as const }
  const widgets = new Map([
    ["w0", { forKind: "k" }],
    ["w1", { forKind: "k", questionOpener: a }],
    ["w2", { forKind: "k", questionOpener: b }],
    ["w3", { forKind: "j", questionOpener: b }],
  ])
  expect(questionOpenerOf(["w0", "w1", "w2"], widgets, "k")).toBe(a)
  expect(questionOpenerOf(["w2"], widgets, "k")).toBe(b)
  expect(questionOpenerOf(["w3"], widgets, "k")).toBeUndefined()
})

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

function setup(receipts: Record<string, object>) {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  act(() => store.receive({ ...worldRows([]), settings: {}, records: { [ANSWER_RECEIPT.id]: receipts } }, []))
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

test("サブミットする前（控えが無い）は、ボタンを出さない", () => {
  setup({})
  expect(screen.queryByRole("button")).toBeNull()
})

test("作業の無いワーカーブックの問いは［控えを見る］で、控えのダイアログを開く", () => {
  const store = setup({ s1: receipt })
  fireEvent.click(screen.getByRole("button", { name: "控えを見る" }))
  expect(store.state.getState().dialog).toMatchObject({ id: "@matomezu/base:answer-receipt", args: { receipt: "s1" } })
})
