import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { emojiRows, tableSource } from "../../../scripts/emoji"
import { emojiGlyph, graphemes } from "../../../web/src/plugins/base/text/graphemes"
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

test("絵で描く字は、表の全部の絵文字と肌色の違いで、幅 1 em", () => {
  const rows = emojiRows()
  expect(rows.length).toBeGreaterThan(1900)
  for (const g of rows.flatMap(r => [r[0], ...r[7]])) {
    expect(graphemes(g)).toEqual([g])
    expect(emojiGlyph(g)).toBe(true)
    expect(textWidth(g, F)).toBe(em(1))
  }
})

test("絵文字の字の表は、今のデータと画像から作った物と同じ", () => {
  const now = readFileSync("web/src/plugins/base/text/emoji-singles.ts", "utf8")
  if (now !== tableSource()) throw new Error("絵文字の字の表が古い。bun scripts/emoji.ts table で作り直す")
})

test("絵文字でない字は絵で描かない", () => {
  for (const g of [
    "あ",
    "a",
    "\u304b\u3099",
    "\u2764",
    "\u00a9",
    "#",
    "1",
    "\u{1F1EF}",
    "a\u200db",
    "a\ufe0f",
    "\u3042\u20e3",
  ])
    expect(emojiGlyph(g)).toBe(false)
})

test("折り返しは絵文字の並びの途中で切らない", () => {
  expect(wrap("あ👨‍👩‍👧い👍🏽", em(2), F)).toEqual(["あ👨‍👩‍👧", "い👍🏽"])
})

test("字数で切るときは見た目の 1 字で数える", () => {
  expect(clampChars("👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧", 2)).toBe("👨‍👩‍👧👨‍👩‍👧…")
})
