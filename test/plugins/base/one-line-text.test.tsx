// 1 行で切る要素（base の OneLineText）の highlight: 呼ぶ側が決めた範囲を、その className の mark で包む
import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import { OneLineText } from "../../../web/src/plugins/base/text/OneLineText"

afterEach(cleanup)

test("highlight の範囲は className の mark で包み、字はそのまま並べる。text の外に出た範囲は端までにする", () => {
  const { container } = render(
    <OneLineText
      text="ログイン画面を直す"
      highlight={{
        ranges: [
          [4, 6],
          [8, 20],
        ],
        className: "hit",
      }}
    />,
  )
  expect(container.textContent).toBe("ログイン画面を直す")
  expect([...container.querySelectorAll("mark.hit")].map(m => m.textContent)).toEqual(["画面", "す"])
})

test("範囲が無ければ mark を置かない", () => {
  const { container } = render(<OneLineText text="abc" highlight={{ ranges: [], className: "hit" }} />)
  expect(container.textContent).toBe("abc")
  expect(container.querySelector("mark")).toBeNull()
})
