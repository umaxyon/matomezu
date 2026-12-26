// 形の定義から引く一覧（shapes.ts の PLACEABLE・TURNABLE）: 編集のダイアログが、字の置き場と向きの入力Form を出す形

import { expect, test } from "bun:test"
import { PLACEABLE, TURNABLE } from "../../../../web/src/plugins/items/shape/shapes"

const ids = (...names: string[]) => names.map(n => `@matomezu/shape:shape-${n}`)

test("字の置き場を変えられる形と、回せる形", () => {
  expect(PLACEABLE).toEqual(ids("rounded", "diamond", "parallelogram", "parallelogram-reversed", "hexagon", "circle"))
  expect(TURNABLE).toEqual(ids("trapezoid", "trapezoid-reversed"))
})
