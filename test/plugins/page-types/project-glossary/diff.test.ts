// 用語提案の差分: 前の文と後の文の、変わった所だけを答える
import { expect, test } from "bun:test"
import { changedSpans } from "../../../../web/src/plugins/page-types/project-glossary/view/diff"

const changed = (before: string, after: string) => {
  const spans = changedSpans(before, after)
  return {
    before: spans.before.map(([from, to]) => before.slice(from, to)),
    after: spans.after.map(([from, to]) => after.slice(from, to)),
  }
}

test("消えた所は前の文に、足した所は後の文に答え、続く語は 1 つにつなぐ", () => {
  expect(changed("紙の一覧。この md とは別", "紙の一覧")).toEqual({ before: ["。この md とは別"], after: [] })
  expect(changed("red and blue", "red or blue, green")).toEqual({ before: ["and"], after: ["or", ", green"] })
  expect(changed("同じ", "同じ")).toEqual({ before: [], after: [] })
})

test("長い文は、前後の同じ所を除いた残りを 1 つの変わった所とする", () => {
  const long = (word: string) => `head ${`${word} same `.repeat(600)}tail`
  const spans = changedSpans(long("a"), long("b"))
  expect([spans.before.length, spans.after.length]).toEqual([1, 1])
})
