// CSS の色の書き方の計算（base/ai-look/css-color.ts）: ブラウザと同じ色になること
import { expect, test } from "bun:test"
import { COLOR_UNKNOWN, hexOf, over, parseCssColor } from "../../../../web/src/plugins/base/ai-look/css-color"

const VARS: Record<string, string> = {
  "--theme-paper": "#ffffff",
  "--tint": "#000000",
  "--mix": "5%",
  "--fill": "var(--theme-paper)",
}
const vars = (name: string) => VARS[name]
const hex = (text: string) => {
  const c = parseCssColor(text, vars)
  return c === COLOR_UNKNOWN ? c : hexOf(over(c, { r: 255, g: 255, b: 255, a: 1 }))
}

test("書き方ごとの色（透ける色は白に重ねた色）", () => {
  const cases: [string, string][] = [
    ["#3B82F6", "#3b82f6"],
    ["#00000080", "#7f7f7f"],
    ["rgb(90, 90, 110)", "#5a5a6e"],
    ["rgba(0, 0, 0, 0.12)", "#e0e0e0"],
    ["rgb(0 0 0 / 50%)", "#808080"],
    ["color-mix(in srgb, rgb(90, 90, 110) 40%, var(--theme-paper))", "#bdbdc5"],
    ["color-mix(in srgb, var(--fill), var(--tint) var(--mix))", "#f2f2f2"],
    ["color-mix(in srgb, #ff0000, #0000ff)", "#800080"],
    ["color-mix(in srgb, #ff0000 30%, #0000ff 20%)", "#cc80b3"],
    ["var(--none, #123456)", "#123456"],
    ["var(--none)", COLOR_UNKNOWN],
    ["hsl(0 0% 0%)", COLOR_UNKNOWN],
    ["color-mix(in oklch, #fff, #000)", COLOR_UNKNOWN],
  ]
  for (const [text, want] of cases) expect([text, hex(text)]).toEqual([text, want])
})
