// AI に見せる対象の定義（engine/ai-catalog.ts）: 索引キーで探す種類の説明の後ろに、一覧の既定の並びと件数の文が付くこと。
// 載せない物だけの一覧の並びが違う種類はそれも付き、索引キーで探さない種類には付かないこと

import { expect, test } from "bun:test"
import { aiCatalog } from "../../web/src/engine/ai-catalog"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { STORY } from "../../web/src/plugins/taskboard/story/story"
import { TICKET } from "../../web/src/plugins/taskboard/ticket/ticket"
import { assemble } from "../../web/src/store/plugin"

const ASSEMBLED = assemble(BUILTIN, [], BUILTIN_CONTROL_CENTER)
const SUBJECTS = aiCatalog(ASSEMBLED).subjects
const described = (id: string) => SUBJECTS.find(s => s.id === id)?.description

test("載せない物だけの一覧の並びが違う種類は、両方の並びと件数が付く", () => {
  expect(described(TICKET.id)).toBe(
    `${TICKET.aiDescription} The list goes by number ascending, 100 at a time. With unlisted only, it lists by completedAt descending, 20 at a time.`,
  )
})

test("載せない物だけの一覧の並びを書かない種類は、一覧の並びと件数だけが付く", () => {
  expect(described(STORY.id)).toBe(`${STORY.aiDescription} The list goes by createdAt ascending, 100 at a time.`)
})

test("索引キーで探さない種類には付かない", () => {
  const plain = [...ASSEMBLED.catalog.core.subjects.values()].filter(s => s.aiBrief && !s.aiList)
  expect(plain.length).toBeGreaterThan(0)
  for (const s of plain) expect(described(s.id)).toBe(s.aiDescription)
})

test("作例は目次に出さず、目次のページのタイプが自分の作例の id を並べ、全文が名前・いつ使うか・英語で組んだページを持つ", () => {
  const catalog = aiCatalog(ASSEMBLED)
  const branch = "@matomezu/flowchart:branch"
  expect("examples" in catalog.index).toBe(false)
  const whole = catalog.examples.find(e => e.id === branch)!
  expect(whole.description).toContain("diamond")
  expect(whole.page).toMatchObject({ id: branch, type: "@matomezu/flowchart:flowchart", title: "Branch" })
  expect(JSON.stringify(whole.page)).toContain("Receive the request")
  expect(catalog.index.pageTypes.find(t => t.id === "@matomezu/flowchart:flowchart")?.examples).toEqual([
    branch,
    "@matomezu/flowchart:loop",
  ])
})

test("物を置かせないシステムフォルダは、目次の行に holdsNothing をデータで持つ（置かせるフォルダは持たない）", () => {
  const folders = aiCatalog(ASSEMBLED).systemFolders
  const of = (id: string) => folders.find(f => f.id === id)
  expect(of("@matomezu/base:scrap-tray")).toMatchObject({ holdsNothing: true })
  expect(of("@matomezu/base:examples")).toMatchObject({ holdsNothing: true })
  expect(of("@matomezu/base:documents")).not.toHaveProperty("holdsNothing")
})
