// 形の文字: 定義の textOf（無ければキャプション）を、紙の上の位置の順に空行で区切って並べる（base/search/shape-text.ts）

import { expect, test } from "bun:test"
import type { ShapeData } from "../../../web/src/core/def/item"
import { shapesText } from "../../../web/src/plugins/base"
import { NEST_BOX } from "../../boxes"
import { CORE_CATALOG } from "../../support"

const ART = "@matomezu/art:shape-pc"

const art = (id: string, x: number, y: number, caption: string): ShapeData => ({
  id,
  item: ART,
  x,
  y,
  w: 100,
  h: 60,
  props: { caption },
})
const text = (shapes: readonly ShapeData[]) => shapesText(CORE_CATALOG, shapes)

test("上から下、縦の範囲が重なって横に並んだ物は左から右に、空行で区切る。少し下にずれた横並びも左から", () => {
  const shapes = [art("c", 0, 200, "下"), art("b", 300, 10, "右"), art("a", 0, 0, "左")]
  expect(text(shapes)).toBe("左\n\n右\n\n下")
})

test("子の形は親の文字のあとに、親の中の位置の順で続ける", () => {
  const nest: ShapeData = {
    id: "n",
    item: NEST_BOX,
    x: 0,
    y: 0,
    w: 400,
    h: 300,
    props: {},
    blocks: [{ id: "k", text: "入れ物", align: "left" }],
    shapes: [art("y", 150, 100, "中の右"), art("x", 10, 100, "中の左")],
  } as ShapeData
  expect(text([art("after", 0, 400, "外"), nest])).toBe("入れ物\n\n中の左\n\n中の右\n\n外")
})

test("textOf の無い形はキャプションの装飾を外した文字。文字の無い形と機能台帳に無いアイテムは飛ばす", () => {
  const unknown: ShapeData = { id: "u", item: "@x/none:shape", x: 0, y: 100, props: {} }
  expect(text([art("a", 0, 0, "**太**{warn:字}"), unknown, art("e", 0, 200, "")])).toBe("太字")
  expect(text([art("e", 0, 0, "")])).toBe("")
})
