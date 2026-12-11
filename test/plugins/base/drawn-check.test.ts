// 紙を置かず、ページを絵にも描かないプレゼンテーションの印 drawn: false の確かめ: paper: false のときだけ書ける（E162）。
// ビューがページを絵に描くなら書けず（E163）、描かないなら書く（E164）
import { expect, test } from "bun:test"
import { BUILTIN } from "../../../web/src/plugins"
import { DRAWN_CHECK } from "../../../web/src/plugins/base/print-preview"
import { DRAWN_VIEW_CHECK } from "../../../web/src/plugins/base/scrap/ScrapView"
import { BUILTIN_UI } from "../../../web/src/plugins/ui"
import { assembleUi } from "../../../web/src/ui/plugin"
import { CORE_CATALOG } from "../../support"

const UI = assembleUi(BUILTIN_UI)
const MARKDOWN = CORE_CATALOG.pageTypes.get("@matomezu/markdown:markdown")?.presentation as string

test("ビルトインのプレゼンテーションは、drawn: false を描かない物だけが、paper: false と一緒に書く", () => {
  expect(DRAWN_CHECK(CORE_CATALOG).map(p => p.code)).toEqual([])
  expect(DRAWN_VIEW_CHECK(BUILTIN, UI).map(p => p.code)).toEqual([])
})

test("paper: false の無いプレゼンテーションの drawn: false は E162", () => {
  const presentations = new Map([["t:p", { id: "t:p", drawn: false }]])
  expect(DRAWN_CHECK({ ...CORE_CATALOG, presentations } as never).map(p => [p.code, p.params])).toEqual([
    ["E162", { id: "t:p" }],
  ])
})

test("ページを絵に描くビューのプレゼンテーションの drawn: false は E163、描かないビューで drawn: false が無ければ E164", () => {
  const plugins = [
    {
      id: "t",
      presentations: [
        { id: MARKDOWN, paper: false, drawn: false },
        { id: "t:list", paper: false },
      ],
    },
  ]
  expect(DRAWN_VIEW_CHECK(plugins as never, UI).map(p => [p.code, p.params])).toEqual([
    ["E163", { id: MARKDOWN }],
    ["E164", { id: "t:list" }],
  ])
})
