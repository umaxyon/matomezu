import { expect, test } from "bun:test"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import { SHOWN_UNDER_CHECK, shownBackyardsOf } from "../../../web/src/plugins/base/library/shown-under"
import { AI_DRAWN_CHECK } from "../../../web/src/plugins/base/pages/ai-drawn"
import { AI_FIELDS_OUTLINE_CHECK } from "../../../web/src/plugins/base/pages/ai-fields-outline"
import { RELEASE_NOTES } from "../../../web/src/plugins/page-types/release-notes"
import { PROJECT_INFO, PROJECT_INFO_FOLDER } from "../../../web/src/plugins/taskboard/release-notes/project-info"
import { CORE_CATALOG } from "../../support"

// 機能台帳の写しに、バックヤードの定義を足す・差し替える
const withYards = (...yards: { id: string; shownUnder?: string; shownToVisitors?: true }[]): CoreCatalog => ({
  ...CORE_CATALOG,
  backyards: new Map([...CORE_CATALOG.backyards, ...yards.map(y => [y.id, y] as const)]),
})
const codes = (catalog: CoreCatalog) => SHOWN_UNDER_CHECK(catalog).map(p => p.code)

test("プロジェクト情報のバックヤードは、同じ taskboard のシステムフォルダの下に映す", () => {
  expect(shownBackyardsOf(CORE_CATALOG).get(PROJECT_INFO_FOLDER.id)).toBe(PROJECT_INFO.id)
  expect(codes(CORE_CATALOG)).toEqual([])
})

test("shownUnder は、同じプラグインの、物を置かせないシステムフォルダを、ほかのバックヤードと重ならずに名指し、バックヤードはビジターに見せる物。そうでなければ台帳アセンブルで E086〜E089", () => {
  const other = "@matomezu/taskboard:other"
  expect(codes(withYards({ id: other, shownUnder: "@matomezu/base:documents", shownToVisitors: true }))).toEqual([
    "E086",
  ])
  expect(codes(withYards({ id: other, shownUnder: "@matomezu/taskboard:nothing", shownToVisitors: true }))).toEqual([
    "E086",
  ])
  expect(
    codes(withYards({ id: "@matomezu/taskboard:x", shownUnder: PROJECT_INFO_FOLDER.id, shownToVisitors: true })),
  ).toEqual(["E087"])
  expect(codes(withYards({ ...PROJECT_INFO, shownToVisitors: undefined } as never))).toEqual(["E088"])
  const holding = { ...CORE_CATALOG, systemFolders: new Map(CORE_CATALOG.systemFolders) }
  holding.systemFolders.set(PROJECT_INFO_FOLDER.id, { ...PROJECT_INFO_FOLDER, holdsNothing: undefined } as never)
  expect(codes(holding)).toEqual(["E089"])
})

test("ビューが描く物を AI に見せる（aiDrawn）ページのタイプは、drawn という名前のフィールドを持てない。持てば台帳アセンブルで E090", () => {
  const notes = CORE_CATALOG.pageTypes.get(RELEASE_NOTES.id)
  if (!notes) throw new Error("no release notes type")
  expect(AI_DRAWN_CHECK(CORE_CATALOG)).toEqual([])
  const clashing = { ...notes, fields: { ...notes.fields, drawn: {} } } as never
  const catalog = { ...CORE_CATALOG, pageTypes: new Map([...CORE_CATALOG.pageTypes, [notes.id, clashing]]) }
  expect(AI_DRAWN_CHECK(catalog).map(p => p.code)).toEqual(["E090"])
})

test("フィールドの目次（aiFieldsOutline）に書けるのは、そのタイプのフィールドだけ。ほかの名前は台帳アセンブルで E154", () => {
  const glossary = CORE_CATALOG.pageTypes.get("@matomezu/project-glossary:project-glossary")
  const outlined = glossary?.aiFieldsOutline?.fields.terms
  if (!glossary?.aiFieldsOutline || !outlined) throw new Error("no outline of the glossary's terms")
  expect(AI_FIELDS_OUTLINE_CHECK(CORE_CATALOG)).toEqual([])
  const wrong = { ...glossary, aiFieldsOutline: { ...glossary.aiFieldsOutline, fields: { nothing: outlined } } }
  const catalog = { ...CORE_CATALOG, pageTypes: new Map([...CORE_CATALOG.pageTypes, [glossary.id, wrong]]) }
  expect(AI_FIELDS_OUTLINE_CHECK(catalog).map(p => p.code)).toEqual(["E154"])
})
