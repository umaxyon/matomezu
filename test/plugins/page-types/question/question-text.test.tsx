// クエスチョンの質問文: 本当の改行も、文字どおりの \n（バックスラッシュと n）も、<br/> で改行して見せる
import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import { QuestionText, questionLines } from "../../../../web/src/plugins/page-types/question/view/QuestionText"

afterEach(cleanup)

test("文字どおりの \\n と本当の改行で行に分ける", () => {
  expect(questionLines("たとえば次のような時です。\\n・このホストの AI と")).toEqual([
    "たとえば次のような時です。",
    "・このホストの AI と",
  ])
  expect(questionLines("一行目\n二行目\r\n三行目")).toEqual(["一行目", "二行目", "三行目"])
  expect(questionLines("改行の無い文")).toEqual(["改行の無い文"])
})

test("行の間に <br/> を挟み、\\n の文字は出さない", () => {
  const { container } = render(<QuestionText text={"一行目\\n二行目\\n三行目"} />)
  const p = container.querySelector("p")
  expect(p?.querySelectorAll("br").length).toBe(2)
  expect(p?.textContent).toBe("一行目二行目三行目")
})
