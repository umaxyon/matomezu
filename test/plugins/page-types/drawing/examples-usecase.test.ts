// 図面の作例「できる事と使う人」: 線の端は exitAt・enterAt を人の絵と楕円の大きさから割合で書いている。
// 絵や楕円の大きさが変わると端がずれるので、人ごとに線が絵の 1 点から出て、何にも重ならないことを見張る
import { expect, test } from "bun:test"
import "../../../../web/src/engine/engine"
import type { ConnectorData } from "../../../../web/src/core/def/item"
import type { ItemPage } from "../../../../web/src/core/placed"
import { itemAiOverlaps } from "../../../../web/src/plugins/base/ai-look/overlaps"
import { examplePage, examplesOf } from "../../../../web/src/plugins/base/examples"
import { allRectsOf, portAreasOf } from "../../../../web/src/plugins/base/place/placed"
import { linesDrawnPaths } from "../../../../web/src/plugins/items/line/drawn"
import { USECASE_EXAMPLE } from "../../../../web/src/plugins/page-types/drawing/examples"
import { CORE_CATALOG } from "../../../support"

test("ユースケース図の作例の線は、人ごとに絵の 1 点から出て、楕円の端に入り、何にも重ならない", () => {
  const example = examplesOf(CORE_CATALOG).find(e => e.def === USECASE_EXAMPLE)
  expect(example).toBeDefined()
  const page = examplePage(CORE_CATALOG, example!, "ja") as unknown as ItemPage
  const areas = portAreasOf(CORE_CATALOG, page, allRectsOf(CORE_CATALOG, page))
  const lines = (page.items ?? []).filter(i => "from" in i) as unknown as ConnectorData[]
  const paths = new Map(linesDrawnPaths(lines, areas, false).map(d => [d.id, d.points]))
  for (const person of ["customer", "clerk"]) {
    const own = lines.filter(l => l.from === person)
    const starts = new Set(own.map(l => JSON.stringify(paths.get(l.id)?.[0])))
    expect(starts.size).toBe(1)
    for (const l of own) {
      const end = paths.get(l.id)?.at(-1)
      const ellipse = areas.get(l.to)
      expect(end?.y).toBe((ellipse?.y ?? 0) + (ellipse?.h ?? 0) / 2)
    }
  }
  expect(itemAiOverlaps(CORE_CATALOG, page)).toEqual([])
})
