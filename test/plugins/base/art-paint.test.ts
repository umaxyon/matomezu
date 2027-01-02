// シェイプの絵の色: 絵が自分で決める色（Picture の colors）と、形の色の重なり

import { expect, test } from "bun:test"
import { paintVars } from "../../../web/src/plugins/base/art/paint"

test("絵が自分で決める色は塗りと線の既定になり、形の色は塗りだけを替える。どちらも無ければテーマのまま", () => {
  const own = { colors: { fill: "#428afa", line: "#162e4a" } }
  expect(paintVars(own, undefined)).toEqual({ "--art-fill": "#428afa", "--art-line": "#162e4a" })
  expect(paintVars(own, "#36ba94")).toEqual({ "--art-fill": "#36ba94", "--art-line": "#162e4a" })
  expect(paintVars({}, "#36ba94")).toEqual({ "--art-fill": "#36ba94" })
  expect(paintVars({}, undefined)).toBeUndefined()
})
