// ラインビューの、離したばかりの形（LineView の useReleasedOnce）: 形を並べるビューが渡した物を 1 回の描画だけ見て、
// そのあとラインビューだけが描き直しても（前と同じ物が来ても）空にする（付け替えをし直さない）

import { expect, test } from "bun:test"
import { renderHook } from "@testing-library/react"
import { useReleasedOnce } from "../../../../web/src/plugins/items/line/LineView"

test("離したばかりの形は 1 回の描画だけ見る。同じ物がまた来れば空、新しく離せばまた 1 回見る", () => {
  const first = new Set(["b"])
  const { result, rerender } = renderHook(({ released }) => useReleasedOnce(released), {
    initialProps: { released: first as ReadonlySet<string> },
  })
  expect([...result.current]).toEqual(["b"])
  rerender({ released: first })
  expect([...result.current]).toEqual([])
  const next = new Set(["a"])
  rerender({ released: next })
  expect([...result.current]).toEqual(["a"])
  rerender({ released: next })
  expect([...result.current]).toEqual([])
})
