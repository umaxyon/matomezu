// 用語の道具の当て方: 文の中の用語の在る所（元の文の位置）
import { expect, test } from "bun:test"
import type { Term } from "../../../../web/src/plugins/page-types/project-glossary/glossary"
import { termFinderOf } from "../../../../web/src/plugins/page-types/project-glossary/term-spots"

const term = (id: string, word: string): Term => ({ id, term: word, meaning: "", category: "" })
const spotsOf = (terms: Term[], text: string) =>
  termFinderOf(terms)(text).map(s => [text.slice(s.start, s.end), s.term.id])

test("長い用語を先に、重ねずに、全部の所に当てる", () => {
  const terms = [term("a", "ブック"), term("b", "ワーカーブック"), term("c", "郵便")]
  expect(spotsOf(terms, "ワーカーブックとブックに郵便を送る。ブック")).toEqual([
    ["ワーカーブック", "b"],
    ["ブック", "a"],
    ["郵便", "c"],
    ["ブック", "a"],
  ])
})

test("全角と半角・大文字と小文字・空白をそろえて当て、元の文の位置を返す", () => {
  const terms = [term("a", "AI room")]
  expect(spotsOf(terms, "この ＡＩ　Ｒoom で")).toEqual([["ＡＩ　Ｒoom", "a"]])
  expect(spotsOf(terms, "the airoom is")).toEqual([["airoom", "a"]])
})

test("英字の用語は、英字の語の途中には当てない", () => {
  const terms = [term("a", "MCP"), term("b", "id")]
  expect(spotsOf(terms, "MCPS と MCP と idea と id。MCPの")).toEqual([
    ["MCP", "a"],
    ["id", "b"],
    ["MCP", "a"],
  ])
})

test("用語が無ければ当てない", () => {
  expect(spotsOf([], "ブック")).toEqual([])
  expect(spotsOf([term("a", "ブック")], "")).toEqual([])
})
