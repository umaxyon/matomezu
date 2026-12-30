// 問うたページと答えの並び: 今の定義と版の違う写し（アンサー控えの、移し替えられなかった写し）と、機能台帳に無いタイプのページは、ビューで描かず、名前と読めない旨だけを出す
import { afterEach, expect, test } from "bun:test"
import { cleanup, render, screen } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { AskedAnswers } from "../../../web/src/plugins/base/answer-sheet/AskedAnswers"
import { QUESTION } from "../../../web/src/plugins/page-types/question/question"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { testPage } from "../../lineup"

afterEach(cleanup)

const question = (id: string, title: string, extra: object = {}) =>
  testPage(QUESTION.id, id, {
    title,
    question: `${title}の問い`,
    choices: { pick: "one", options: [{ id: "o1", label: "左" }] },
    ...extra,
  } as never)

test("定義より新しい版の写しは「読めません」と名前だけ、ほかの写しは答えのビューで描く", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  const pages = [question("p1", "配置"), question("p2", "色", { defVersions: { [QUESTION.id]: 3 } })]
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <AskedAnswers pages={pages} answers={{ p1: { chosen: ["o1"] }, p2: { chosen: ["o1"] } }} />
    </MatomezuProvider>,
  )
  expect(screen.getByText("配置の問い")).toBeTruthy()
  expect(screen.queryByText("色の問い")).toBeNull()
  expect(screen.getByText("色")).toBeTruthy()
  expect(screen.getAllByText("このページは読めません")).toHaveLength(1)
})

test("機能台帳に無いタイプのページは「読めません」と名前だけ、ほかのページは答えのビューで描く", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  const pages = [question("p1", "配置"), { ...question("p2", "色"), type: "@gone/ask:ask" }]
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <AskedAnswers pages={pages} answers={{ p1: { chosen: ["o1"] }, p2: { chosen: ["o1"] } }} />
    </MatomezuProvider>,
  )
  expect(screen.getByText("配置の問い")).toBeTruthy()
  expect(screen.getByText("色")).toBeTruthy()
  expect(screen.getAllByText("このページは読めません")).toHaveLength(1)
})
