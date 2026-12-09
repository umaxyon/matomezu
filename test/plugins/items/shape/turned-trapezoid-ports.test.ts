// 回した台形のつなぎ口（shape/outline.ts の turned）: 上下の辺の真ん中は、斜めの辺の上まで内側に寄せる。
// 斜めの辺の食い込みは高さの 1/3 までなので、高さ 30 未満の低い台形では、寄せる幅も高さに合わせて小さくなる

import { expect, test } from "bun:test"
import { outlinePortInset } from "../../../../web/src/plugins/base/outline/outline"
import { SHAPE_RULES } from "../../../../web/src/plugins/items/shape/outline"

const near = (n: number) => Math.round(n * 1000) / 1000

for (const kind of ["trapezoid", "trapezoid-reversed"] as const) {
  test(`${kind} を回すと、上下のつなぎ口を斜めの辺の上に置き、低いほど寄せる幅が小さい`, () => {
    const turned = SHAPE_RULES[kind].turned
    if (!turned) throw new Error("回せる形")
    const insetAt = (h: number) => {
      const i = outlinePortInset(turned.outline({ w: 96, h }))
      return [i.top, i.right, i.bottom, i.left].map(near)
    }
    // 高さ 30 以上は食い込み 10 の半分
    expect(insetAt(40)).toEqual([5, 0, 5, 0])
    // 高さ 30 未満は食い込みが高さの 1/3 になり、その半分
    expect(insetAt(24)).toEqual([4, 0, 4, 0])
    expect(insetAt(18)).toEqual([3, 0, 3, 0])
  })
}
