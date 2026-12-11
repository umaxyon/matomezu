// props に直す値を重ねる（utils/merged-props.ts の mergedProps）: 直す値の項目で上書きし、null の項目は消す。元の props は変えない
import { expect, test } from "bun:test"
import { mergedProps } from "../../../web/src/plugins/base/utils/merged-props"

test("直す値の項目で上書きし、無い項目は足し、直さない項目は残す", () => {
  expect(mergedProps({ a: 1, b: "x" }, { b: "y", c: true })).toEqual({ a: 1, b: "y", c: true })
})

test("直す値で null の項目は消し、元に無い項目の null は足さない", () => {
  expect(mergedProps({ a: 1, b: "x" }, { b: null, c: null })).toEqual({ a: 1 })
})

test("元の props は変えない", () => {
  const props = { a: 1 }
  mergedProps(props, { a: null })
  expect(props).toEqual({ a: 1 })
})
