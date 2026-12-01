// 名前で選ぶ縦の並び（RowChoices）: 行を押すと選び、選べない行は選べず、clearable なら同じ行で外す。組は見出しを持ち、組をまたいで 1 つのラジオの並び
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { NO_CHOICE, RowChoices } from "../../../web/src/plugins/base/dialog-host/FormParts"

afterEach(cleanup)

const OPTIONS = [
  { value: "you", label: "あなた" },
  { value: "ai", label: "sub5_work", aside: <span>zz</span> },
  { value: "off", label: "mac の利用者", disabled: true },
] as const

test("行を押すと、その値を知らせる。添え字は名前の右に描く", () => {
  const got: string[] = []
  render(<RowChoices label="先手" options={OPTIONS} value="you" onChange={v => got.push(v)} />)
  expect(screen.getByRole<HTMLInputElement>("radio", { name: "あなた" }).checked).toBe(true)
  fireEvent.click(screen.getByText("sub5_work"))
  expect(got).toEqual(["ai"])
  expect(screen.getByText("zz")).toBeTruthy()
})

test("選べない行は、押しても知らせない", () => {
  const got: string[] = []
  render(<RowChoices label="先手" options={OPTIONS} value="you" onChange={v => got.push(v)} />)
  expect(screen.getByRole<HTMLInputElement>("radio", { name: "mac の利用者" }).disabled).toBe(true)
  fireEvent.click(screen.getByText("mac の利用者"))
  expect(got).toEqual([])
})

test("clearable なら、選んでいる行をもう一度押すと外す", () => {
  const got: (string | typeof NO_CHOICE)[] = []
  render(<RowChoices label="先手" options={OPTIONS} value="you" clearable onChange={v => got.push(v)} />)
  fireEvent.click(screen.getByRole("radio", { name: "あなた" }))
  expect(got).toEqual([NO_CHOICE])
})

test("組は見出しの名前の付いた区切りで、組をまたいでも 1 つのラジオの並び", () => {
  render(
    <RowChoices
      label="後手"
      groups={[
        { heading: "このホスト", options: [{ value: "you", label: "あなた" }] },
        { heading: "mac", aside: <span>?</span>, options: [{ value: "mac-ai", label: "mac の sub2_work" }] },
      ]}
      value="you"
      onChange={() => {}}
    />,
  )
  expect(screen.getByRole("group", { name: "mac" }).textContent).toContain("mac の sub2_work")
  const names = screen.getAllByRole<HTMLInputElement>("radio").map(r => r.name)
  expect(new Set(names).size).toBe(1)
})
