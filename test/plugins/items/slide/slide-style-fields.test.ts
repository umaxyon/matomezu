// スライドのバーに並ぶ見た目の入力Formは、アイテムの種類で決まる（各定義の style-fields。item-rules.ts の styleFieldsOf）
import { expect, test } from "bun:test"
import { styleFieldsOf } from "../../../../web/src/plugins/items/slide/item-rules"
import { changedBox } from "../../../../web/src/plugins/items/slide/props"
import {
  CALLOUT,
  CURVE,
  ELLIPSE,
  FREE_LINE,
  RECTANGLE,
  STRAIGHT_LINE,
  TEXT_FRAME,
} from "../../../../web/src/plugins/items/slide/slide"
import { commonFields, showsGroupBar } from "../../../../web/src/plugins/items/slide/view/StyleFields"
import { CORE_CATALOG } from "../../../support"

const fieldsOf = (item: string) => styleFieldsOf(CORE_CATALOG, item)

test("文字枠は文字色・横の寄せ・縦の位置と箱（塗り・枠の色・枠の太さ・外形）、吹き出しは文字色・横の寄せ・縦の位置と本体の塗り・枠の色・枠の太さ・外形と尾の先の固定、線は色・太さ・点線（矢印は直線だけ）、楕円と長方形は塗り・枠の色・枠の太さ。知らない種類は何も出さない", () => {
  expect(fieldsOf(TEXT_FRAME.id)).toEqual([
    "text-color",
    "text-align",
    "text-v-align",
    "box-fill",
    "box-outline",
    "box-outline-width",
    "box-form",
  ])
  expect(fieldsOf(CALLOUT.id)).toEqual([
    "text-color",
    "text-align",
    "text-v-align",
    "fill",
    "outline",
    "outline-width",
    "form",
    "tail-fixed",
  ])
  expect(fieldsOf(FREE_LINE.id)).toEqual(["color", "width", "dashed"])
  expect(fieldsOf(CURVE.id)).toEqual(["color", "width", "dashed", "arrow", "fill", "join"])
  expect(fieldsOf(STRAIGHT_LINE.id)).toEqual(["color", "width", "dashed", "arrow"])
  expect(fieldsOf(ELLIPSE.id)).toEqual(["fill", "outline", "outline-width"])
  expect(fieldsOf(RECTANGLE.id)).toEqual(["fill", "outline", "outline-width"])
  expect(fieldsOf("other:item")).toEqual([])
})

test("複数を選んだときは、どの種類にもある入力Formだけが並ぶ", () => {
  expect(commonFields(CORE_CATALOG, [FREE_LINE.id, STRAIGHT_LINE.id])).toEqual(["color", "width", "dashed"])
  expect(commonFields(CORE_CATALOG, [ELLIPSE.id, FREE_LINE.id])).toEqual([])
  expect(commonFields(CORE_CATALOG, [ELLIPSE.id, RECTANGLE.id])).toEqual(["fill", "outline", "outline-width"])
  expect(commonFields(CORE_CATALOG, [TEXT_FRAME.id, TEXT_FRAME.id])).toEqual(fieldsOf(TEXT_FRAME.id))
  expect(commonFields(CORE_CATALOG, [])).toEqual([])
})

test("複数を選んだとき、共通の入力Formが無い組み合わせ（文字枠と楕円）ではバーを出さない", () => {
  expect(showsGroupBar(CORE_CATALOG, [TEXT_FRAME.id, ELLIPSE.id])).toBe(false)
  expect(showsGroupBar(CORE_CATALOG, [STRAIGHT_LINE.id, FREE_LINE.id])).toBe(true)
})

test("文字枠の箱: 無い箱に塗りを付けると枠なしの箱になり、塗りも枠も無く長方形に戻れば箱を外す", () => {
  expect(changedBox(undefined, { fill: "#3366cc" })).toEqual({ fill: "#3366cc", stroke: "none" })
  expect(changedBox(undefined, { stroke: "#cc3333" })).toEqual({ stroke: "#cc3333" })
  expect(changedBox(undefined, { form: "rounded" })).toEqual({ form: "rounded" }) // 枠は文字の色
  expect(changedBox({ fill: "#3366cc", stroke: "none" }, { fill: null })).toBeNull()
  expect(changedBox({ fill: "#3366cc", stroke: "none", form: "rounded" }, { form: null })).toEqual({
    fill: "#3366cc",
    stroke: "none",
  })
  expect(changedBox({ stroke: "none", form: "rounded" }, { form: null })).toBeNull()
})
