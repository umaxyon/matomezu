// クエスチョンのページ 1 枚と答えを縮めて描くビュー（taskboard の拡張ポイント answer-view）: 選んだ選択肢に印、今は無い選択肢を選んでいればその印、書いた文。答えていなければ「答えていない」
import { afterEach, expect, test } from "bun:test"
import { cleanup, render, screen } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { NO_ANSWER } from "../../../../web/src/plugins/base"
import { QUESTION } from "../../../../web/src/plugins/page-types/question/question"
import { QUESTION_VIEW } from "../../../../web/src/plugins/page-types/question/view/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../../web/src/plugins/ui"
import { createMatomezu } from "../../../../web/src/store/create"
import { MatomezuProvider } from "../../../../web/src/ui/store-context"
import { testPage } from "../../../lineup"

afterEach(cleanup)

const page = testPage(QUESTION.id, "p1", {
  title: "配置",
  question: "一覧の列はどちらに？",
  choices: {
    pick: "one",
    options: [
      { id: "o1", label: "左" },
      { id: "o2", label: "右", recommended: true },
    ],
  },
} as never)

function show(answer: unknown) {
  const View = QUESTION_VIEW["@matomezu/taskboard:answer-view"]
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <View page={page} answer={answer} />
    </MatomezuProvider>,
  )
}

test("選んだ選択肢に印が付き、書いた文が出る。今は無い選択肢を選んでいれば、その印も出る", () => {
  show({ chosen: ["o2", "old"], text: "右がよい" })
  expect(screen.getByText("一覧の列はどちらに？")).toBeTruthy()
  expect(screen.getByText("右").closest("li")?.hasAttribute("data-chosen")).toBe(true)
  expect(screen.getByText("左").closest("li")?.hasAttribute("data-chosen")).toBe(false)
  expect(screen.getByText("今は無い選択肢")).toBeTruthy()
  expect(screen.getByText("「右がよい」")).toBeTruthy()
  expect(screen.queryByText("答えていない")).toBeNull()
})

test("答えていなければ「答えていない」", () => {
  show(NO_ANSWER)
  expect(screen.getByText("答えていない")).toBeTruthy()
})
