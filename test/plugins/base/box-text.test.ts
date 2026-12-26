// 鳥ツールで四角で囲んだ字: 伝言の本文の書き始めにする引用と、値を拾う入力Form（password などは拾わない）
import { expect, test } from "bun:test"
import { quickLabelOver } from "../../../web/src/plugins/base/note"
import { inputValueOf, quoteOf } from "../../../web/src/plugins/base/note/box-text"
import { NOTE_QUOTE_MAX, NOTE_TEXT_MAX, noteTextOver } from "../../../web/src/plugins/base/note/length"

test("字が無ければ引用も空", () => {
  expect(quoteOf("")).toBe("")
})

test("何行かの字は、行ごとに > を付け、あとに空の行を置く", () => {
  expect(quoteOf("進捗\n完了 5 / 10")).toBe("> 進捗\n> 完了 5 / 10\n\n")
})

test("字を書く入力Formと書く所の値は拾い、password と字でない入力Formは拾わない", () => {
  const input = (type: string | null) => {
    const el = document.createElement("input")
    if (type !== null) el.setAttribute("type", type)
    el.value = "ひみつ"
    return el
  }
  expect(inputValueOf(input(null))).toBe("ひみつ")
  expect(inputValueOf(input("search"))).toBe("ひみつ")
  expect(inputValueOf(input("password"))).toBeNull()
  expect(inputValueOf(input("checkbox"))).toBeNull()
  const area = document.createElement("textarea")
  area.value = "本文"
  expect(inputValueOf(area)).toBe("本文")
  expect(inputValueOf(document.createElement("div"))).toBeNull()
})

test("引用は、行頭の印とあとの空の行まで含めて上限に収め、超える分は切って … を付ける", () => {
  // 上限ちょうどは切らない（印 2 字とあとの空の行 2 字）
  const fits = "あ".repeat(NOTE_QUOTE_MAX - 4)
  expect(quoteOf(fits)).toBe(`> ${fits}\n\n`)
  for (const text of [
    `${fits}あ`,
    "長い一行".repeat(1000),
    Array(3000).fill("a").join("\n"),
    Array(100).fill("あ".repeat(35)).join("\n"),
  ]) {
    const quote = quoteOf(text)
    expect(quote.length).toBeLessThanOrEqual(NOTE_QUOTE_MAX)
    expect(quote).toMatch(/[^>\s]…\n\n$/)
  }
})

test("引用は、2 つで 1 字の絵文字の途中と、字の無い行では切らない", () => {
  for (const shift of [0, 1, 2, 3, 4, 5]) {
    const emoji = quoteOf("a".repeat(shift) + "😀".repeat(NOTE_QUOTE_MAX))
    expect(emoji).not.toMatch(/\p{Surrogate}/u)
    expect(emoji).toEndWith("😀…\n\n")
    const lines = quoteOf(`${"あ".repeat(NOTE_QUOTE_MAX - 8 + shift)}\nいいいいいい`)
    expect(lines.length).toBeLessThanOrEqual(NOTE_QUOTE_MAX)
    expect(lines).toMatch(/[あい]…\n\n$/)
  }
})

test("ワンタッチ操作のボタンの文言だけで超えるのは、書いている文が上限に収まるときだけ", () => {
  const label = "閉じてください"
  expect(noteTextOver("あ".repeat(NOTE_TEXT_MAX))).toBe(0)
  expect(noteTextOver("あ".repeat(NOTE_TEXT_MAX + 3))).toBe(3)
  const room = NOTE_TEXT_MAX - label.length - 1
  expect(quickLabelOver("", label)).toBe(false)
  expect(quickLabelOver("あ".repeat(room), label)).toBe(false)
  expect(quickLabelOver("あ".repeat(room + 1), label)).toBe(true)
  expect(quickLabelOver("あ".repeat(NOTE_TEXT_MAX), label)).toBe(true)
  expect(quickLabelOver("あ".repeat(NOTE_TEXT_MAX + 1), label)).toBe(false)
})
