// 作例を写す（base の examples/example-copy.ts）: 作例を利用者の言語で組んだページを、中の id を振り直して、日付フォルダの末尾にブックの外のページとして置く。
// 名前は作例の名前（重なれば番号を付ける）。無い作例は断る
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { HOME_ID, type Library } from "../../../web/src/core/folders"
import { perform } from "../../../web/src/core/perform"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { examplePage, examplesOf } from "../../../web/src/plugins/base/examples"
import { DOCUMENTS } from "../../../web/src/plugins/base/library/system-folders"
import { CORE_CATALOG, libraryWith, NAMING, sequence } from "../../support"

const COPY = "@matomezu/base:example-copy"
const BRANCH = "@matomezu/flowchart:branch"
const act = perform as unknown as (
  library: Library,
  action: string,
  args: object,
  c: object,
) => { ok: boolean; next?: Library; result?: { page: string; folder: string }; reason?: string }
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
    items: { id: string; from?: string }[]
  }
  expect([made.title, made.type]).toEqual(["分岐", "@matomezu/flowchart:flowchart"])
  const example = examplesOf(CORE_CATALOG).find(e => e.def.id === BRANCH)!
  const original = examplePage(CORE_CATALOG, example, "ja") as unknown as { items: { id: string }[] }
  // 中の id は全部新しく、つなぐものは新しい id を指す
  const before = new Set(original.items.map(i => i.id))
  expect(made.items.some(i => before.has(i.id))).toBe(false)
  const now = new Set(made.items.map(i => i.id))
  expect(made.items.filter(i => i.from !== undefined).every(i => now.has(i.from!))).toBe(true)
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
