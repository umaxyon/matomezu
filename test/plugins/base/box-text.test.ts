// 鳥ツールで四角で囲んだ字: 伝言の本文の書き始めにする引用と、値を拾う入力Form（password などは拾わない）
import { expect, test } from "bun:test"
import { inputValueOf, quoteOf } from "../../../web/src/plugins/base/note/box-text"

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
