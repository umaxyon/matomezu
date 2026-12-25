import { expect, test } from "bun:test"
import { estimatedCardHeight } from "../../../web/src/plugins/taskboard/board/card-window"

test("大きなカードだけ、全角と半角を合わせて名前を折り返す高さを見積もる", () => {
  const line = "あ".repeat(16)
  const height = (name: string) => estimatedCardHeight("large", name, 1, true)
  expect(height(line)).toBe(height("短い"))
  expect(height(`${line}字`)).toBeGreaterThan(height(line))
  expect(height("W".repeat(25))).toBeGreaterThan(height("i".repeat(25)))
  expect(height("短い\n題")).toBe(height("短い 題"))
  for (const size of ["small", "medium"] as const)
    expect(estimatedCardHeight(size, line.repeat(3), 0, false)).toBe(estimatedCardHeight(size, "短い", 0, false))
})
