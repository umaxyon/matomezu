// クエスチョンの質問文: マークダウンで描く。文字どおりの \n（バックスラッシュと n）は、読む前に本当の改行にする
import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { questionSpanLabel } from "../../../../web/src/plugins/page-types/question/question"
import { questionMarkdown, questionOffsets } from "../../../../web/src/plugins/page-types/question/question-text"
import { QuestionText } from "../../../../web/src/plugins/page-types/question/view/QuestionText"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../../web/src/plugins/ui"
import { createMatomezu } from "../../../../web/src/store/create"
import { MatomezuProvider } from "../../../../web/src/ui/store-context"

afterEach(cleanup)

function show(text: string) {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  return render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <QuestionText text={text} of="p1" />
    </MatomezuProvider>,
  )
}

test("文字どおりの \\n は本当の改行にし、本当の改行はそのまま", () => {
  expect(questionMarkdown("たとえば次のような時です。\\n・このホストの AI と")).toBe(
    "たとえば次のような時です。\n・このホストの AI と",
  )
  expect(questionMarkdown("一行目\n二行目")).toBe("一行目\n二行目")
})

test("**太字** は太字に、箇条書きはリストに描き、\\n の文字は出さない", () => {
  const { container } = show("どちらに**しますか**。\\n\\n- 左\\n- 右")
  expect(container.querySelector("strong")?.textContent).toBe("しますか")
  expect(container.querySelectorAll("li").length).toBe(2)
  expect(container.textContent).not.toContain("\\n")
  expect(container.textContent).not.toContain("**")
})

test("文字どおりの \\n を改行に直した字と、元の字の位置を写し合う（\\n の 2 字は改行 1 字に当たる）", () => {
  const source = "ab\\ncd"
  expect(questionMarkdown(source)).toBe("ab\ncd")
  const { toSource, toText } = questionOffsets(source)
  expect([0, 1, 2, 3, 4, 5].map(toSource)).toEqual([0, 1, 2, 4, 5, 6])
  expect([0, 1, 2, 3, 4, 5, 6].map(toText)).toEqual([0, 1, 2, 3, 3, 4, 5])
})

test("質問文のスパンの名前は、原文の位置を描いた字に写して、書き方の記号を外した見える字", () => {
  const source = "前の行\\n名前は**どれ**に"
  const start = source.indexOf("名前")
  expect(questionSpanLabel(source, { start, end: source.indexOf("に") }).trim()).toBe("名前はどれ")
})
