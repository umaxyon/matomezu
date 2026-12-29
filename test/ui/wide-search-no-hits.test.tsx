// 横断検索の全文: 「当たりなし」は、打った言葉の答えが届いてから出す（打つのを待っている間と、答えを待つ間は出さない）
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen } from "@testing-library/react"
import type { WideSearchAnswer } from "../../web/src/core/wide-search"
import { renderScreen } from "../screen"

afterEach(cleanup)

test("打ってすぐと答えを待つ間は「当たりなし」を出さず、答えが 0 件なら出す。言葉を変えたら、また待つ", async () => {
  const answers: ((a: WideSearchAnswer) => void)[] = []
  renderScreen({ search: () => new Promise<WideSearchAnswer>(answer => answers.push(answer)) })
  fireEvent.click(screen.getByRole("button", { name: "横断検索" }))
  fireEvent.click(await screen.findByRole("button", { name: "全文" }))
  const input = await screen.findByRole("textbox", { name: "検索する言葉" })
  const noHits = () => screen.queryByText("当たりなし") !== null
  const asked = async (n: number) => {
    while (answers.length < n) await act(() => new Promise(done => setTimeout(done, 20)))
  }
  fireEvent.change(input, { target: { value: "あ" } })
  expect(noHits()).toBe(false)
  await asked(1)
  expect(noHits()).toBe(false)
  await act(async () => answers[0]?.({ total: 0, hits: [] }))
  expect(noHits()).toBe(true)
  fireEvent.change(input, { target: { value: "あい" } })
  expect(noHits()).toBe(false)
  await asked(2)
  await act(async () => answers[1]?.({ total: 0, hits: [] }))
  expect(noHits()).toBe(true)
})
