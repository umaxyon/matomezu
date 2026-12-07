// クエスチョンの画面が答えを扱う関数: 選択肢を押すと、1 つ選ぶ問いは押した物だけ、いくつも選ぶ問いは入り切り。空の答えは消す
import { expect, test } from "bun:test"
import {
  imageRemoved,
  imagesAdded,
  pressed,
  withImages,
  withoutGone,
  written,
} from "../../../../web/src/plugins/page-types/question/answering"

test("1 つ選ぶ問いは押した物だけを選び、いくつも選ぶ問いは入り切りする。何も無くなれば答えを消す", () => {
  expect(pressed({ chosen: ["a"] }, "b", "one")).toEqual({ chosen: ["b"] })
  expect(pressed({ chosen: ["a"] }, "b", "many")).toEqual({ chosen: ["a", "b"] })
  expect(pressed({ chosen: ["a", "b"] }, "a", "many")).toEqual({ chosen: ["b"] })
  expect(pressed({ chosen: ["a"] }, "a", "one")).toBeUndefined()
  expect(pressed({ chosen: ["a"], text: "x" }, "a", "one")).toEqual({ text: "x" })
  expect(written({ chosen: ["a"] }, "  ")).toEqual({ chosen: ["a"] })
  expect(written({}, "")).toBeUndefined()
})

test("添えた画像だけの答えも答え。選択肢・文を変えても画像は残り、画像を全部外して何も無くなれば答えを消す", () => {
  expect(withImages({}, ["i1"])).toEqual({ images: ["i1"] })
  expect(pressed({ images: ["i1"] }, "a", "one")).toEqual({ chosen: ["a"], images: ["i1"] })
  expect(written({ images: ["i1"] }, "x")).toEqual({ text: "x", images: ["i1"] })
  expect(withImages({ text: "x", images: ["i1"] }, [])).toEqual({ text: "x" })
  expect(withImages({ images: ["i1"] }, [])).toBeUndefined()
})

test("画像を足すと、もう添えている物は重ねずに後ろへ。外すと残りだけ、無くなれば画像を外す", () => {
  expect(imagesAdded({ text: "a", images: ["x"] }, ["x", "y"])).toEqual({ text: "a", images: ["x", "y"] })
  expect(imageRemoved({ text: "a", images: ["x", "y"] }, "x")).toEqual({ text: "a", images: ["y"] })
  expect(imageRemoved({ images: ["x"] }, "x")).toBeUndefined()
})

test("今の選択肢に無い選択肢を答えから外す（無ければ同じ答え。選択肢が無くなれば選択を全部外し、空になれば空の答え）", () => {
  const options = [{ id: "a" }, { id: "b" }]
  const kept = { chosen: ["a"], text: "x" }
  expect(withoutGone(kept, options)).toBe(kept)
  expect(withoutGone({ chosen: ["a", "z"], text: "x" }, options)).toEqual({ chosen: ["a"], text: "x" })
  expect(withoutGone({ chosen: ["z"], text: "x" }, undefined)).toEqual({ text: "x" })
  expect(withoutGone({ chosen: ["z"] }, options)).toEqual({})
})
