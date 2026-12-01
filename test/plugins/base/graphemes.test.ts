import { expect, test } from "bun:test"
import { emojiSequence, graphemes } from "../../../web/src/plugins/base/text/graphemes"
import { clampChars, type Font, textWidth, wrap } from "../../../web/src/plugins/base/text/text"

const F: Font = { size: 10, weight: 400 }
const em = (n: number) => n * 10

test.each([
  ["1 つの符号の絵文字", "😄", ["😄"]],
  ["異体字セレクタ付き", "❤️", ["❤️"]],
  ["ZWJ でつないだ家族", "👨‍👩‍👧", ["👨‍👩‍👧"]],
  ["肌色付き", "👍🏽", ["👍🏽"]],
  ["肌色付きの ZWJ の並び", "🧑🏽‍💻", ["🧑🏽‍💻"]],
  ["国旗は地域指標の 2 つ組", "🇯🇵🇺🇸", ["🇯🇵", "🇺🇸"]],
  ["タグの並びの旗", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", ["🏴󠁧󠁢󠁳󠁣󠁴󠁿"]],
  ["キーキャップ", "1️⃣#️⃣", ["1️⃣", "#️⃣"]],
  ["結合文字の濁点", "が", ["が"]],
  ["CRLF", "a\r\nb", ["a", "\r\n", "b"]],
  ["改行のあとの結合文字は束ねない", "\ń", ["\n", "́"]],
  ["和文と英字", "あa😄", ["あ", "a", "😄"]],
  ["空", "", []],
])("%s", (_, text, want) => {
  expect(graphemes(text)).toEqual(want)
  expect(graphemes(text).join("")).toBe(text)
})

test("絵文字の並びは幅 1 em。1 つの符号の字は今の表", () => {
  for (const g of ["❤️", "👨‍👩‍👧", "👍🏽", "🇯🇵", "1️⃣", "🏴󠁧󠁢󠁳󠁣󠁴󠁿"]) {
    expect(emojiSequence(g)).toBe(true)
    expect(textWidth(g, F)).toBe(em(1))
  }
  expect(emojiSequence("😄")).toBe(false)
  expect(textWidth("😄", F)).toBe(em(1))
  expect(emojiSequence("が")).toBe(false)
})

test("折り返しは絵文字の並びの途中で切らない", () => {
  expect(wrap("あ👨‍👩‍👧い👍🏽", em(2), F)).toEqual(["あ👨‍👩‍👧", "い👍🏽"])
})

test("字数で切るときは見た目の 1 字で数える", () => {
  expect(clampChars("👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧", 2)).toBe("👨‍👩‍👧👨‍👩‍👧…")
})
