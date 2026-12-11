// 図面の作例のクラス図と ER 図: 線の端が指す行（exitPart・enterPart）は、どの言語でも線の両端の箱の行に在る。
// 作例の確かめ（EXAMPLES_CHECK）は線の両端の箱が在るかまでしか見ないので、手で書いた行の id のずれをここで見張る
import { expect, test } from "bun:test"
import { examplePage, examplesOf } from "../../../../web/src/plugins/base/examples"
import { CLASS_EXAMPLE, ER_EXAMPLE } from "../../../../web/src/plugins/page-types/drawing/examples-class-er"
import { CORE_CATALOG } from "../../../support"

type Row = { id: string }
type Item = {
  id: string
  from?: string
  to?: string
  props?: { exitPart?: string; enterPart?: string }
  attrs?: Row[]
  ops?: Row[]
  columns?: Row[]
}

test("クラス図と ER 図の作例の線は、両端の箱に在る行を指す", () => {
  for (const def of [CLASS_EXAMPLE, ER_EXAMPLE]) {
    const example = examplesOf(CORE_CATALOG).find(e => e.def === def)
    expect(example).toBeDefined()
    for (const lang of ["en", "ja"] as const) {
      const items = examplePage(CORE_CATALOG, example!, lang).items as unknown as Item[]
      const rows = new Map(items.map(i => [i.id, [...(i.attrs ?? []), ...(i.ops ?? []), ...(i.columns ?? [])]]))
      const ends: [string | undefined, string][] = items.flatMap(i => [
        ...(i.props?.exitPart ? [[i.from, i.props.exitPart] as [string | undefined, string]] : []),
        ...(i.props?.enterPart ? [[i.to, i.props.enterPart] as [string | undefined, string]] : []),
      ])
      if (def === ER_EXAMPLE) expect(ends.length).toBe(6)
      for (const [box, part] of ends) expect(rows.get(box ?? "")?.some(r => r.id === part)).toBe(true)
    }
  }
})
