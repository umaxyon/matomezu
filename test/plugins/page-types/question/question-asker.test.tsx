// クエスチョンの左上（問いの並びの上）に、問うた AI の鳥と、クエスチョンの在るワーカーブックの作業の名前（チケットなら番号）を出す。
// 乗せるとワークルームの名前。問うたワークルームが無ければ鳥を、ワーカーブックでなければ名前を出さない

import { afterEach, expect, test } from "bun:test"
import { cleanup, screen, within } from "@testing-library/react"
import { QUESTION } from "../../../../web/src/plugins/page-types/question/question"
import { renderQuestion } from "./render-question"

afterEach(cleanup)

const setup = (options: { worker: boolean; rooms: boolean }) => renderQuestion(QUESTION.id, options).container

test("問いの並びの上に、問うた AI の鳥とチケットの番号を出し、乗せるとワークルームの名前", () => {
  const container = setup({ worker: true, rooms: true })
  const outline = screen.getByRole("navigation", { name: "問い" })
  const asker = outline.querySelector("[data-question-asker]")
  expect(asker).not.toBeNull()
  expect(asker?.getAttribute("title")).toBe("sub7_desk")
  expect(within(asker as HTMLElement).getByText("M-0324")).toBeTruthy()
  expect(asker?.querySelector("[aria-hidden]")).not.toBeNull()
  // 問いの一覧には題を出さない
  expect(asker?.textContent).toBe("M-0324")
  // 問いの上の行にも置き、番号のあとにチケットの題を同じ字の並びで続ける（広いときは、この行の鳥を CSS で隠す）
  const all = container.querySelectorAll("[data-question-asker]")
  expect(all.length).toBe(2)
  const head = [...all].find(a => !outline.contains(a))
  expect(head?.textContent).toBe("M-0324 クエスチョンの左上")
  expect(head?.querySelectorAll("span").length).toBeGreaterThan(1)
})

test("問うたワークルームが無ければ鳥を出さず、番号だけ", () => {
  setup({ worker: true, rooms: false })
  const asker = screen.getByRole("navigation", { name: "問い" }).querySelector("[data-question-asker]")
  expect(asker?.getAttribute("title")).toBeNull()
  expect(asker?.textContent).toBe("M-0324")
})

test("ワーカーブックでなければ番号を出さず、鳥だけ", () => {
  setup({ worker: false, rooms: true })
  const asker = screen.getByRole("navigation", { name: "問い" }).querySelector("[data-question-asker]")
  expect(asker?.getAttribute("title")).toBe("sub7_desk")
  expect(asker?.textContent).toBe("")
})
