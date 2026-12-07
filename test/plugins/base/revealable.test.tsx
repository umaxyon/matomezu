// Revealable: 物の要素を囲む、名乗り出た要素の実装に、内側から外側の順で頼む。名乗り出ていない要素と、外の端より外は頼まない。
// リストは、頼まれた行を行の並びのスクロールの見える所へ動かす
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, render } from "@testing-library/react"
import { useState } from "react"
import { holdAround, revealAround, useRevealable } from "../../../web/src/plugins/base/stand/revealable"
import { rowScroll } from "../../../web/src/plugins/items/list/reveal"

function Box({ name, calls, children }: { name: string; calls: string[]; children?: React.ReactNode }) {
  const ref = useRevealable({ reveal: id => calls.push(`${name}:${id}`) })
  return <div ref={ref}>{children}</div>
}

afterEach(cleanup)

test("物を囲む Revealable に、内側から外側の順で頼む。外の端と、その外は頼まない", () => {
  const calls: string[] = []
  const { container } = render(
    <Box name="outside" calls={calls}>
      <Box name="stage" calls={calls}>
        <Box name="outer" calls={calls}>
          <div>
            <Box name="inner" calls={calls}>
              <span id="thing" />
            </Box>
          </div>
        </Box>
      </Box>
    </Box>,
  )
  const thing = container.querySelector("#thing")!
  const stage = container.firstElementChild!.firstElementChild!
  revealAround(thing, stage, "a1")
  expect(calls).toEqual(["inner:a1", "outer:a1"])
})

test("リストの行は、見えていれば動かさず、上にはみ出すか入りきらなければ行の上に、下にはみ出せば行の下にそろえる", () => {
  expect(rowScroll(10, 20, 100)).toBe(0)
  expect(rowScroll(-30, 20, 100)).toBe(-30)
  expect(rowScroll(90, 20, 100)).toBe(10)
  expect(rowScroll(50, 300, 100)).toBe(50)
})

function Menu() {
  const [held, setHeld] = useState(false)
  const ref = useRevealable({
    hold: () => {
      setHeld(true)
      return () => setHeld(false)
    },
  })
  return (
    <div ref={ref} data-held={held}>
      <span id="inside" />
    </div>
  )
}

test("hold を重ねて頼まれた入れ物は、最後の 1 つが離されるまで開いたまま。同じ離す関数を 2 回呼んでも 1 回と数える。reveal だけの Revealable は hold で何も起きない", () => {
  const calls: string[] = []
  const { container } = render(
    <Box name="outer" calls={calls}>
      <Menu />
    </Box>,
  )
  const menu = container.querySelector("[data-held]")!
  const inside = container.querySelector("#inside")!
  let first = () => {}
  let second = () => {}
  act(() => {
    first = holdAround(inside)
    second = holdAround(inside)
  })
  expect(menu.getAttribute("data-held")).toBe("true")
  act(() => {
    first()
    first()
  })
  expect(menu.getAttribute("data-held")).toBe("true")
  act(() => second())
  expect(menu.getAttribute("data-held")).toBe("false")
  expect(calls).toEqual([])
})
