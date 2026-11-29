// クエスチョンの画面が答えを扱う関数: 選択肢を押すと、1 つ選ぶ問いは押した物だけ、いくつも選ぶ問いは入り切り。空の答えは消す
import { expect, test } from "bun:test"
import { pressed, written } from "../../../../web/src/plugins/page-types/question/answering"

test("1 つ選ぶ問いは押した物だけを選び、いくつも選ぶ問いは入り切りする。何も無くなれば答えを消す", () => {
  expect(pressed({ chosen: ["a"] }, "b", "one")).toEqual({ chosen: ["b"] })
  expect(pressed({ chosen: ["a"] }, "b", "many")).toEqual({ chosen: ["a", "b"] })
  expect(pressed({ chosen: ["a", "b"] }, "a", "many")).toEqual({ chosen: ["b"] })
  expect(pressed({ chosen: ["a"] }, "a", "one")).toBeUndefined()
  expect(pressed({ chosen: ["a"], text: "x" }, "a", "one")).toEqual({ text: "x" })
  expect(written({ chosen: ["a"] }, "  ")).toEqual({ chosen: ["a"] })
  expect(written({}, "")).toBeUndefined()
})
