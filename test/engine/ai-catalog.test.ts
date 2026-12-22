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

// ページのタイプごとの形（設定の項目・フィールド）は、ページのタイプの全文にだけ見せる（目次とアクションの引数には無い）
const CATALOG = aiCatalog(ASSEMBLED)
const TREE = "@matomezu/tree:tree"

test("ページのタイプの全文は、そのタイプの settings と fields（add・update）の形を JSON Schema で持ち、無い形は null。目次の行は id・title・grouping・grows と作例の id だけ", () => {
  const markdown = CATALOG.pageTypes.find(t => t.id === "@matomezu/markdown:markdown")
  expect(markdown?.fields.add).toMatchObject({ type: "object", properties: { text: { type: "string" } } })
  expect(CATALOG.pageTypes.find(t => t.id === "@matomezu/drawing:drawing")?.fields).toEqual({ add: null, update: null })
  for (const row of CATALOG.index.pageTypes)
    expect(
      Object.keys(row)
        .filter(k => k !== "examples" && k !== "drawingGuide")
        .sort(),
    ).toEqual(["grouping", "grows", "id", "title"])
})

test("ページを足す・直すアクションの引数は、タイプごとの形を持たない（settings と fields は、ページのタイプを読むよう言うだけ）", () => {
  // page-create-over は利用者だけのアクションで、AI に見せない
  const keys: Record<string, string[]> = {
    "page-add": ["settings", "fields"],
    "page-create": ["settings", "fields"],
    "worker-page-add": ["settings", "fields"],
    "page-update": ["settings", "fields"],
    "pages-update": ["settings"],
  }
  for (const [id, held] of Object.entries(keys)) {
    const args = CATALOG.actions.find(a => a.id === `@matomezu/base:${id}`)?.args as {
      properties: Record<string, object>
    }
    for (const key of held) {
      const shown = args.properties[key]
      expect(shown).toMatchObject({ type: "object", description: expect.stringContaining("actions ids") })
      expect(JSON.stringify(shown)).not.toContain("@matomezu/")
    }
  }
  const book = CATALOG.actions.find(a => a.id === "@matomezu/base:book-create")?.args as object
  expect(JSON.stringify(book)).not.toContain(TREE)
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

test("描くときの指針は、名乗ったタイプの全文に guide を、目次に index の 1 行を出す（名乗らないタイプには出ない）", () => {
  const drawing = "@matomezu/drawing:drawing"
  const core = ASSEMBLED.catalog.core
  const type = core.pageTypes.get(drawing)!
  const pageTypes = new Map(core.pageTypes)
  pageTypes.set(drawing, { ...type, aiDrawingGuide: { guide: "Leave room.", index: "Read the guide." } })
  const catalog = aiCatalog({ ...ASSEMBLED, catalog: { ...ASSEMBLED.catalog, core: { ...core, pageTypes } } })
  expect(catalog.pageTypes.find(t => t.id === drawing)).toMatchObject({ drawingGuide: "Leave room." })
  expect(Object.keys(catalog.pageTypes.find(t => t.id === drawing)!)).not.toContain("indexDrawingGuide")
  expect(catalog.index.pageTypes.find(t => t.id === drawing)).toMatchObject({ drawingGuide: "Read the guide." })
  const plain = aiCatalog(ASSEMBLED)
  expect(plain.pageTypes.some(t => "drawingGuide" in t)).toBe(false)
  expect(plain.index.pageTypes.some(t => "drawingGuide" in t)).toBe(false)
})

test("アイテムの全文はケイパビリティを持つ: 箱と内包ボックスは、子を持てる（nests）かで見分けられる", () => {
  const items = aiCatalog(ASSEMBLED).items
  const capabilitiesOf = (id: string) => items.find(i => i.id === id)?.capabilities
  expect(capabilitiesOf("@matomezu/box:shape-nest-box")).toContain("nests")
  expect(capabilitiesOf("@matomezu/box:shape-box")).not.toContain("nests")
  expect(capabilitiesOf("@matomezu/box:shape-box")).toContain("resizable")
})

test("中身を持つ形の全文は、中身のフィールドの形（content）を持ち、中の物の id は要るフィールドに入れない。中身の無い形は持たない", () => {
  const items = aiCatalog(ASSEMBLED).items
  const content = (id: string) => (items.find(i => i.id === id) as { content?: unknown } | undefined)?.content
  const list = content("@matomezu/list:shape-list") as {
    properties: { children: { items: { properties: object; required: string[] } } }
  }
  const row = list.properties.children.items
  expect(Object.keys(row.properties)).toContain("id")
  expect(row.required).not.toContain("id")
  expect(row.required).toContain("props")
  expect(content("@matomezu/box:shape-box")).toHaveProperty("properties.blocks")
  expect(content("@matomezu/shape:shape-star")).toBeUndefined()
})

test("目次は、アクションを対象ごと、アイテムを種類ごとに、設定・対象の定義・テーマはそのまま、id → 題名で全部並べる。代表色は id → 意味", () => {
  const { index } = CATALOG
  const rows = (groups: Record<string, Record<string, string>>) =>
    Object.entries(groups).flatMap(([by, titles]) => Object.entries(titles).map(([id, title]) => [by, id, title]))
  expect(rows(index.actions).sort()).toEqual(CATALOG.actions.map(a => [a.target, a.id, a.title]).sort())
  expect(rows(index.items).sort()).toEqual(CATALOG.items.map(i => [i.kind, i.id, i.title]).sort())
  for (const name of ["settings", "subjects", "themes"] as const)
    expect(Object.entries(index[name])).toEqual(CATALOG[name].map(r => [r.id, r.title]))
  expect(Object.entries(index.colors)).toEqual(CATALOG.colors.map(c => [c.id, c.meaning]))
})

test("郵便とアノテーションの種類の目次の行は、説明を持ち、props の形を持たない", () => {
  for (const row of [...CATALOG.index.mails, ...CATALOG.index.annotations])
    expect(Object.keys(row).sort()).toEqual(["description", "id", "title"])
})

// 目次はどの AI もセッションの初めに 1 回読む。組み込みのプラグインの分で 25,000 バイト（約 7 千トークン）を超えない。
// 機能が増えて超えるときは、上限を上げずに目次を削る: 目次の行に全文の物（説明の長い文・形）が入っていないか、説明を縮められないか。
// 利用者が入れるプラグインの分と、本当の答えに足される warnings は測らない（目次の行の形で抑える）。
// Go のテストでなくここで測るのは、プラグインだけを直した取り込みの頼みの確かめでも流れるようにするため
test("AI の目次は 25,000 バイトを超えない", () => {
  const LIMIT = 25000
  const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v))
  // 答えの形（12 字の版と目次）で測る
  const total = bytes({ version: "0".repeat(12), index: CATALOG.index })
  const tables = Object.entries(CATALOG.index)
    .map(([name, table]) => `${name} ${bytes(table)}`)
    .join(", ")
  if (total > LIMIT)
    throw new Error(
      `the AI index is ${total} bytes, over ${LIMIT}. Do not raise the limit: shorten the index (${tables})`,
    )
})
