import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { emojiRows, tableSource } from "../../../scripts/emoji"
import { emojiFileName, emojiGlyph, graphemes, mayHaveEmoji } from "../../../web/src/plugins/base/text/graphemes"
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
  ["印を 2 つ分けて書いた字", "e\u0302\u0301a", ["e\u0302\u0301", "a"]],
  ["字母に分けて書いたハングル", "\u1112\u1161\u11ab\u1100\u116e\u11a8", ["\u1112\u1161\u11ab", "\u1100\u116e\u11a8"]],
  ["終声だけ分けて書いたハングル", "\ud558\u11ab\ud55c", ["\ud558\u11ab", "\ud55c"]],
  ["合成した字のハングルは 1 字ずつ", "한국어", ["한", "국", "어"]],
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

test("短い名前は絵文字の文字で引き、入力候補の先頭の名前を保つ", () => {
  const names = new Map(emojiRows().map(r => [r[0], r[2]]))
  expect(names.get("😡")).toEqual(["pout", "rage"])
  expect(names.get("❤️")).toEqual(["heart"])
})

test("絵文字の字の表は、今のデータと画像から作った物と同じ", () => {
  const now = readFileSync("web/src/plugins/base/text/emoji-singles.ts", "utf8")
  if (now !== tableSource()) throw new Error("絵文字の字の表が古い。bun scripts/emoji.ts table で作り直す")
})

test("絵で描く字を含む文字列は、どれも mayHaveEmoji が真", () => {
  for (const g of emojiRows().flatMap(r => [r[0], ...r[7]])) expect(mayHaveEmoji(`名前 ${g} 12#`)).toBe(true)
  for (const s of ["", "見積 2026-12 #3 (c) a*b", "\u00a9\u00ae", "\u304b\u3099"]) expect(mayHaveEmoji(s)).toBe(false)
})

test("画像のファイル名は符号を 16 進でつなぎ、FE0F を入れない", () => {
  expect(emojiFileName("\u{1F604}")).toBe("emoji_u1f604.svg")
  expect(emojiFileName("\u2764\ufe0f")).toBe("emoji_u2764.svg")
  expect(emojiFileName("1\ufe0f\u20e3")).toBe("emoji_u0031_20e3.svg")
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
