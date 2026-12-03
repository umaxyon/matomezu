// HTML のページを紙の高さで切る（html/print.ts の cutAtBreaks）
import { expect, test } from "bun:test"
import { cutAtBreaks } from "../../../../web/src/plugins/page-types/html/print"

const spans = (breaks: number[], total: number, height: number) =>
  cutAtBreaks(breaks, total, height).map(c => [c.start, c.end])

test("紙に入る一番下の切ってよい所で切り、続きを次の紙の頭にする。最後の紙は文書の下端まで", () => {
  expect(spans([30, 60, 90, 120, 150, 180], 200, 100)).toEqual([
    [0, 90],
    [90, 180],
    [180, 200],
  ])
})

test("紙に切ってよい所が無ければ紙の高さで切る。紙に入る文書は 1 枚", () => {
  expect(spans([], 250, 100)).toEqual([
    [0, 100],
    [100, 200],
    [200, 250],
  ])
  expect(spans([30], 100, 100)).toEqual([[0, 100]])
})

test("紙に入る改ページの所（CSS の break-before・break-after: page）では、その一番上で必ず切る。文書の下端の改ページは切らない", () => {
  const forced = (breaks: number[], total: number, height: number, pages: number[]) =>
    cutAtBreaks(breaks, total, height, pages).map(c => [c.start, c.end])
  expect(forced([30, 60, 90, 120, 150, 180], 200, 100, [40])).toEqual([
    [0, 40],
    [40, 120],
    [120, 200],
  ])
  expect(forced([30, 60, 90], 100, 200, [100])).toEqual([[0, 100]])
})
