// クエスチョンの「前回の回答」: 同じワーカーブックで一番あとにサブミットした物を、チケットスクリーンの右の枠で開く。広いときの問いの並びの下と、狭いときの問いの上の行に置く（どちらを見せるかは CSS）。
// サブミットした物が無いとき・作業に結ばないブックでは出さない。上下に分けて出るのは e2e（ticket-screen.spec.ts）

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen } from "@testing-library/react"
import { QUESTION } from "../../../../web/src/plugins/page-types/question/question"
import { AT, renderQuestion } from "./render-question"

afterEach(cleanup)

const receipt = (id: string, title: string, submittedAt: string, book = "b1") => ({
  id,
  book,
  title,
  workroom: "r1",
  answers: {},
  sent: [],
  pages: [],
  openedAt: AT,
  submittedAt,
})
const setup = (options: { worker: boolean; receipts: readonly { id: string }[] }) =>
  renderQuestion(QUESTION.id, options).store

const links = () => screen.queryAllByRole("button", { name: "前回の回答" })

test("一番あとにサブミットした物の名前を札に持ち、押すとチケットを開いて右にその回答を出す", () => {
  const store = setup({
    worker: true,
    receipts: [
      receipt("old", "古い相談", "2026-12-01T00:00:00.000Z"),
      receipt("new", "新しい相談", "2026-12-03T00:00:00.000Z"),
      receipt("mid", "間の相談", "2026-12-02T00:00:00.000Z"),
      receipt("other", "ほかのチケットの相談", "2026-12-04T00:00:00.000Z", "b2"),
    ],
  })
  expect(links().map(l => l.title)).toEqual(["新しい相談", "新しい相談"])
  expect(screen.getByRole("navigation", { name: "問い" }).contains(links()[0] as HTMLElement)).toBe(true)
  act(() => {
    fireEvent.click(links()[0] as HTMLElement)
  })
  const opened = store.state.getState().window.screens.find(s => s.def === "@matomezu/taskboard:ticket-screen")
  expect(opened?.props).toEqual({ ticket: "t1" })
  expect(screen.getByRole("region", { name: "クエスチョン" }).textContent).toContain("新しい相談")
})

test("サブミットした物が無ければ出さない", () => {
  setup({ worker: true, receipts: [] })
  expect(links()).toEqual([])
})

test("作業に結ばないブックでは、サブミットした物があっても出さない", () => {
  setup({ worker: false, receipts: [receipt("new", "新しい相談", AT)] })
  expect(links()).toEqual([])
})
