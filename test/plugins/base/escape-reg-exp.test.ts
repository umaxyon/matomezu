// 正規表現の中で、字をそのままの字として読む式にする
import { expect, test } from "bun:test"
import { escapeRegExp } from "../../../web/src/plugins/base/utils/escape-reg-exp"

test("正規表現で意味を持つ記号を全部含む字が、そのままの字に当たる", () => {
  const text = ".*+?^$" + "{}()|[]\\a-b/"
  expect(new RegExp(`^${escapeRegExp(text)}$`, "u").test(text)).toBe(true)
  expect(new RegExp(`^${escapeRegExp("a.b")}$`).test("axb")).toBe(false)
})
