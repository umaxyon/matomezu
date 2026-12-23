// 作例の文字は、選べるどの言語でも全部見える: … で切れる所が無く、リストは行が全部入る高さを持ち、レーダーチャートの軸の名前が入り、置いたアイテムどうしが重ならない
// （訳の長さは言語で違うので、言語を足したときや作例を変えたときに、はみ出した物をここで見つける）
import { expect, test } from "bun:test"
import "../../../web/src/engine/engine"
import type { ItemPage } from "../../../web/src/core/placed"
import { itemAiOverlaps } from "../../../web/src/plugins/base/ai-look/overlaps"
import { aiTruncatedOfPage, NO_AI_TRUNCATED } from "../../../web/src/plugins/base/ai-look/truncated"
import { examplePage, examplesOf } from "../../../web/src/plugins/base/examples"
import { listFitHeight } from "../../../web/src/plugins/items/list/size"
import { areasOf } from "../../../web/src/plugins/page-types/data/chart/areas"
import { radarLayout } from "../../../web/src/plugins/page-types/data/chart/radar"
import { CORE_CATALOG } from "../../support"

const LIST = "@matomezu/list:shape-list"

for (const lang of CORE_CATALOG.languages.keys())
  test(`作例の文字は ${lang} で全部見える`, () => {
    const cut: unknown[] = []
    for (const example of examplesOf(CORE_CATALOG)) {
      const page = examplePage(CORE_CATALOG, example, lang) as unknown as ItemPage
      // 切れは、置いたアイテムの無いページ（スライドなど）でも確かめる
      const truncated = aiTruncatedOfPage(CORE_CATALOG, page)
      if (truncated !== NO_AI_TRUNCATED) cut.push(...truncated.map(t => [example.def.id, t.id, t.parts]))
      if (!page.items) continue
      cut.push(...itemAiOverlaps(CORE_CATALOG, page).map(o => [example.def.id, "overlap", o]))
      for (const item of page.items as unknown as { id: string; item: string; w: number; h: number }[]) {
        if (item.item !== LIST) continue
        const list = item as unknown as { children: Parameters<typeof listFitHeight>[0]; props: never }
        const need = listFitHeight(list.children, item.w, list.props)
        if (need > item.h) cut.push([example.def.id, item.id, { need, h: item.h }])
      }
    }
    expect(cut).toEqual([])
  })

test("作例のレーダーチャートの軸の名前は、どの言語でも切れない", () => {
  const cut: unknown[] = []
  let drawn = 0
  const examples = examplesOf(CORE_CATALOG)
  for (const lang of CORE_CATALOG.languages.keys())
    for (const example of examples) {
      const page = examplePage(CORE_CATALOG, example, lang) as unknown as ItemPage
      for (const item of (page.items ?? []) as unknown as {
        w: number
        h: number
        props: Parameters<typeof areasOf>[0]
      }[]) {
        if (item.props.view !== "radar") continue
        const of = examples.find(e => e.def.id === item.props.dataset)
        const { table } = examplePage(CORE_CATALOG, of!, lang) as unknown as {
          table: Parameters<typeof radarLayout>[0]
        }
        const layout = radarLayout(table, item.props, areasOf(item.props, item).content)
        if (!layout?.ok) throw new Error(`${example.def.id}: no radar chart`)
        drawn += 1
        cut.push(...layout.spokes.filter(s => s.text !== s.label).map(s => [lang, s.label, s.text]))
      }
    }
  expect(drawn).toBeGreaterThan(0)
  expect(cut).toEqual([])
})
