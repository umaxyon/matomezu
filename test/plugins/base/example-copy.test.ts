// 作例を写す（base の examples/example-copy.ts）: 作例を利用者の言語で組んだページを、中の id を振り直して、日付フォルダの末尾にブックの外のページとして置く。
// 名前は作例の名前（重なれば番号を付ける）。無い作例は断る。描くのに使う作例（グラフの表）も、そのタイプのシステムフォルダの写したサンプルのフォルダへ写し、写しを指す
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { HOME_ID, type Library } from "../../../web/src/core/folders"
import { perform } from "../../../web/src/core/perform"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { examplePage, examplesOf } from "../../../web/src/plugins/base/examples"
import { DOCUMENTS } from "../../../web/src/plugins/base/library/system-folders"
import { DATASETS } from "../../../web/src/plugins/page-types/data/dataset/dataset"
import { CORE_CATALOG, libraryWith, NAMING, sequence } from "../../support"

const COPY = "@matomezu/base:example-copy"
const BRANCH = "@matomezu/flowchart:branch"
const act = perform as unknown as (
  library: Library,
  action: string,
  args: object,
  c: object,
) => {
  ok: boolean
  next?: Library
  result?: { page: string; folder: string; drawsFrom?: { example: string; page: string; folder: string }[] }
  reason?: string
}
const ctx = () => ({
  catalog: CORE_CATALOG,
  controlCenter: BUILTIN_CONTROL_CENTER,
  lang: "ja" as const,
  newId: sequence("n"),
  now: "2026-12-07T00:00:00.000Z",
  today: "2026-12-07",
  actor: USER,
  naming: NAMING,
})

// ドキュメント（id は docs）を書庫ホームの先頭に持つ書庫
function withDocuments(): Library {
  const base = libraryWith([])
  const home = base.folders[HOME_ID]!
  return {
    ...base,
    folders: {
      ...base.folders,
      docs: { folderRole: "folder", id: "docs", systemFolder: DOCUMENTS.id, lineup: [] },
      [HOME_ID]: { ...home, lineup: [{ kind: "folder", id: "docs" }, ...home.lineup] },
    },
  } as Library
}

type Shape = { id: string; from?: string; to?: string }
// 線の両端の形が、並びの何番目か（指す形が無ければ -1）
const endsOf = (items: Shape[]) =>
  items.filter(i => i.from !== undefined).map(l => [l.from, l.to].map(end => items.findIndex(i => i.id === end)))

test("作例を写すと、日付フォルダに、利用者の言語の名前と中身で、中の id を振り直したページができる。もう一度写すと名前に番号が付く", () => {
  const first = act(withDocuments(), COPY, { example: BRANCH }, ctx())
  expect(first).toMatchObject({ ok: true })
  const { page, folder } = first.result!
  const day = first.next!.folders[folder] as unknown as { title?: string; lineup: { id: string }[] }
  expect(day.title).toBe("2026-12-07")
  expect(day.lineup.map(r => r.id)).toEqual([page])
  const made = first.next!.pages[page] as unknown as {
    title: string
    type: string
    items: Shape[]
  }
  expect([made.title, made.type]).toEqual(["分岐", "@matomezu/flowchart:flowchart"])
  const example = examplesOf(CORE_CATALOG).find(e => e.def.id === BRANCH)!
  const original = examplePage(CORE_CATALOG, example, "ja") as unknown as { items: Shape[] }
  // 中の id は全部新しく、線は写した先の、元と同じ形どうしをつなぐ
  const before = new Set(original.items.map(i => i.id))
  expect(made.items.some(i => before.has(i.id))).toBe(false)
  expect(endsOf(original.items)).toHaveLength(7)
  expect(endsOf(made.items)).toEqual(endsOf(original.items))
  expect(JSON.stringify(made)).toContain("申請を受け取る")
  const second = act(first.next!, COPY, { example: BRANCH }, ctx())
  expect((second.next!.pages[second.result!.page] as unknown as { title: string }).title).toBe("分岐 2")
})

test("無い作例は断る", () => {
  expect(act(withDocuments(), COPY, { example: "@matomezu/flowchart:gone" }, ctx()).ok).toBe(false)
})

test("バインダにまとまるタイプの作例は、そのページだけの新しいバインダに入れて置く", () => {
  const done = act(withDocuments(), COPY, { example: "@matomezu/slide-page:three-points" }, ctx())
  expect(done).toMatchObject({ ok: true })
  const { page, folder } = done.result!
  const day = done.next!.folders[folder] as unknown as { lineup: { kind: string; id: string }[] }
  const [entry] = day.lineup
  expect(entry?.kind).toBe("binder")
  const binder = done.next!.folders[entry!.id] as unknown as { pageType: string; lineup: { id: string }[] }
  expect(binder.pageType).toBe("@matomezu/slide-page:slide")
  expect(binder.lineup.map(p => p.id)).toEqual([page])
})

// ドキュメントの書庫に、データセットのフォルダ（id は sets）を足した書庫
function withDatasets(): Library {
  const base = withDocuments()
  const home = base.folders[HOME_ID]!
  return {
    ...base,
    folders: {
      ...base.folders,
      sets: { folderRole: "folder", id: "sets", systemFolder: DATASETS.id, lineup: [] },
      [HOME_ID]: { ...home, lineup: [...home.lineup, { kind: "folder", id: "sets" }] },
    },
  } as Library
}

type Chart = { item: string; props: { dataset: string; x?: string; series: { column: string }[] } }
type Table = { columns: { id: string }[] }

test("グラフのある作例を写すと、表の作例もデータセットの写したサンプルのフォルダへ写り、写したグラフは写した表とその列を指す。2 度目は同じフォルダに置く", () => {
  const first = act(withDatasets(), COPY, { example: "@matomezu/drawing:compare-options" }, ctx())
  expect(first).toMatchObject({ ok: true })
  const [set] = first.result!.drawsFrom!
  expect(set?.example).toBe("@matomezu/data:option-scores")
  const samples = first.next!.folders[set!.folder] as unknown as { title?: string; lineup: { id: string }[] }
  expect(samples.title).toBe("サンプル")
  expect((first.next!.folders.sets as unknown as { lineup: { id: string }[] }).lineup[0]?.id).toBe(set!.folder)
  expect(samples.lineup.map(r => r.id)).toEqual([set!.page])
  const made = first.next!.pages[first.result!.page] as unknown as { items: Chart[] }
  const chart = made.items.find(i => i.item === "@matomezu/data:shape-data")!
  expect(chart.props.dataset).toBe(set!.page)
  const table = (first.next!.pages[set!.page] as unknown as { table: Table }).table
  const columns = new Set(table.columns.map(c => c.id))
  expect([chart.props.x!, ...chart.props.series.map(s => s.column)].every(c => columns.has(c))).toBe(true)
  const second = act(first.next!, COPY, { example: "@matomezu/drawing:compare-options" }, ctx())
  const again = second.result!.drawsFrom![0]!
  expect(again.folder).toBe(set!.folder)
  expect((second.next!.pages[again.page] as unknown as { title: string }).title).toBe("案の評価 2")
})
