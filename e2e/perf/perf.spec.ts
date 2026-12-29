// 箱を数百と線を置いたときの速さ。合否は付けず、数値を端末の表と e2e/.perf/<日時>.json に出す。
// - 描き方: 箱 100・200・250 と線のブックを置き（JSON を PUT）、開くまで・パン（ホイール）・箱のドラッグ・〇から線を引く・左右に同じブックを開いてのパンを測る。
//   ツリー（節 100・200・250）とディレクトリ構成図（中身 100・200・250）も、開くまで・パン・左右でのパンを測る
// - アクション: エンドポイント(MCP)から item-place と line-connect を 250 まで重ね、1 回の perform の時間を COUNTS の区切りごとに分けて測る
// - 書庫から開く: 参加者の AI（用意の口が置く 1 人）と、その担当のチケット 0・200・400 枚、書庫ホームにブック 20 冊を置き、コントロールセンターの書庫でブックを 2 回押して開くまでの
//   操作の応答（INP が見る、押してから次の絵が出るまで）と長い処理を測る（書庫の行ごとに出す作業机の計算が、担当のチケットの数で重くならないか）
// - 書庫の大きさ: 箱 100 のページを持つブックを 0・65・100・200 冊と増やし、それぞれで小さなブックを開くまでと、/api/data の大きさと、開いたあとの JS ヒープ（ガベージコレクションの後）と、
//   書庫の画面でフォルダを作って行が出るまで（書庫の操作は、窓が中身を持たない物が在れば常駐の答えを待って出る）を測る
// - サイドパネル: 書庫ホームにブック 20 冊を置いた書庫の画面で、横断検索の左サイドパネルを開け閉めし、コマの間隔と長い処理と、並べ直しの時間（Chrome の LayoutDuration）を測る
//   （開け閉めの動きの間に、隣の画面を何度も並べ直していないか）
// - 続けて書く: 書庫ホームにブック 400 冊を置き、開いている図面のページに、AI が箱を 64 個休まず足す間と、間を空けて 20 個足す間の、コマの間隔と長い処理を測る
//   （よその変更 1 通の重さが、書庫の大きさで重くならないか）
// - マークダウン: 原文 1000・3000・5000 行のページを左右に並べて開き直すまで・ソースのペインの末尾と先頭に書く・ソースのペインをホイールでスクロールする（描いた文書が付いて行く）のを測る
import { execSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { expect, joinedAiAuth, type Page, test } from "../fixtures"
import { TO_TEXT_END, TO_TEXT_START } from "../helpers/keys"
import { openLibraryScreen } from "../helpers/library"
import { storedRecords } from "../helpers/stored"
import { bookScreenUrl, CONTROL_CENTER_URL, openFirstBook, stagesUrl, urlStages } from "../helpers/url"
import { BOX_SIZE, boxAt, dirBook, gridBook, markdownBook, namedGridBook, PAGE, treeBook } from "./books"
import { awaitItems, installProbe, readyAt, startRecording, stopRecording } from "./probe"

// 測るブックだけを置く（見本のブックは置かない）
test.use({ books: [] })

test.describe.configure({ mode: "serial" })

const COUNTS = [100, 200, 250] // いちばん大きい数は、箱と線でページのアイテムの上限（500）に入る数
const PAN_STEPS = 60 // ホイールを回す回数（行きと帰りで半分ずつ）
const DRAG_STEPS = 60 // ドラッグでポインタを動かす回数（行きと帰りで半分ずつ）

// 並びの要約（ms、小数 1 桁）
function summary(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0
  const r = (n: number) => Math.round(n * 10) / 10
  const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0
  return { count: values.length, avg: r(avg), p50: r(at(0.5)), p95: r(at(0.95)), max: r(sorted.at(-1) ?? 0) }
}

type Recorded = Awaited<ReturnType<typeof stopRecording>>
const measured = (rec: Recorded) => ({
  frame: summary(rec.frames),
  interactions: rec.interactions.map(Math.round),
  longTasks: { count: rec.longTasks.length, total: Math.round(rec.longTasks.reduce((a, t) => a + t.duration, 0)) },
  commits: rec.commits,
  renders: rec.renders,
  itemRedraws: rec.itemRedraws,
})

const MARKDOWN_LINES = [1000, 3000, 5000]
const TYPED = "書き足した字 abc def ghi" // ソースのペインに 1 字ずつ打つ字

const LIBRARY_TICKETS = [0, 200, 400] // 参加者の AI のワークルームが担当のチケットの数（前の段に足して増やす）
const LIBRARY_BOOKS = 20 // 書庫ホームに並べるブックの数

const SIZE_BOOKS = [0, 65, 100, 200] // 書庫の大きさで置くブックの数（前の段に足して増やす）
const SIZE_ITEMS = 100 // そのブックのページ 1 枚の箱の数
const FOLLOW_BOOKS = 400 // 続けて書くときに、書庫ホームに置くブックの数
const FOLLOW_WRITES = [
  { writes: 64, gapMs: 0 },
  { writes: 20, gapMs: 300 },
] // AI が足す箱の数と、1 個ごとに空ける時間

const results: {
  drawing: Record<string, unknown>[]
  actions: Record<string, unknown>[]
  library: Record<string, unknown>[]
  sidePanel: Record<string, unknown>[]
  size: Record<string, unknown>[]
  following: Record<string, unknown>[]
  markdown: Record<string, unknown>[]
} = { drawing: [], actions: [], library: [], sidePanel: [], size: [], following: [], markdown: [] }

// 開いて、図の要素が want 個そろうまでの時間（ページを開き始めてから）
async function open(page: Page, url: string, want: number) {
  await installProbe(page)
  await awaitItems(page, want)
  await page.goto(url)
  await expect.poll(() => readyAt(page), { timeout: 60_000 }).not.toBeNull()
  const ms = Math.round((await readyAt(page))!)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(500)
  return ms
}

// 1 つ目のステージの真ん中でホイールを回し、紙を下へずらしてから戻す
async function pan(page: Page) {
  const stage = (await page.locator("[data-stage]").first().boundingBox())!
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2)
  const since = await startRecording(page)
  for (let i = 0; i < PAN_STEPS; i++) await page.mouse.wheel(0, i < PAN_STEPS / 2 ? 20 : -20)
  await page.waitForTimeout(200)
  return measured(await stopRecording(page, since))
}

// 真ん中あたりの箱をつかみ、右下へ 200 動かしてから元の所へ戻して放す
async function drag(page: Page, n: number) {
  const box = (await page.locator(`[data-item="b${Math.floor(n / 2)}"]`).boundingBox())!
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(from.x, from.y)
  const since = await startRecording(page)
  await page.mouse.down()
  await page.mouse.move(from.x + 200, from.y + 200, { steps: DRAG_STEPS / 2 })
  await page.mouse.move(from.x, from.y, { steps: DRAG_STEPS / 2 })
  await page.mouse.up()
  await page.waitForTimeout(200)
  return measured(await stopRecording(page, since))
}

// 4 行目の左端の箱（画面に入り、ドラッグで選んだ箱でない）の右の〇から、2 つ右の箱（線でつながっていない）へ線を引く。離してから線が描かれるまでの時間も測る
async function connect(page: Page) {
  const from = page.locator('[data-item="b45"]')
  const s = (await from.boundingBox())!
  const to = (await page.locator('[data-item="b47"]').boundingBox())!
  const lines = page.locator("[data-item]:not([data-shape])")
  const before = await lines.count()
  await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2)
  const port = (await from.locator('[data-port="r"]').boundingBox({ timeout: 10_000 }))!
  await page.mouse.move(port.x + port.width / 2, port.y + port.height / 2)
  const since = await startRecording(page)
  await page.mouse.down()
  await page.mouse.move(to.x + 10, to.y + to.height / 2, { steps: DRAG_STEPS / 2 })
  const up = await page.evaluate(() => performance.now())
  await page.mouse.up()
  await expect(lines).toHaveCount(before + 1)
  const drawnMs = Math.round((await page.evaluate(() => performance.now())) - up)
  await page.waitForTimeout(200)
  return { ...measured(await stopRecording(page, since)), drawnMs }
}

const one = (book: string) => bookScreenUrl(book, PAGE)
const split = (book: string) =>
  stagesUrl([
    { book, page: PAGE },
    { book, page: PAGE },
  ])

for (const n of COUNTS) {
  test(`描き方: 箱 ${n}・線 ${n - 1}`, async ({ newPage, request }) => {
    const id = `perf-${n}`
    const put = await request.put(`/api/books-for-test/${id}`, { data: { book: gridBook(id, n), base: 0 } })
    expect(put.ok()).toBe(true)
    const items = n + n - 1

    const single = await newPage()
    const openMs = await open(single, one(id), items)
    const panned = await pan(single)
    const dragged = await drag(single, n)
    const connected = await connect(single)
    await single.close()

    const both = await newPage()
    const openSplitMs = await open(both, split(id), items * 2)
    await expect(both.locator("[data-stage]")).toHaveCount(2)
    const pannedSplit = await pan(both)
    await both.close()

    results.drawing.push({
      book: `図面 箱 ${n}・線 ${n - 1}`,
      openMs,
      openSplitMs,
      pan: panned,
      drag: dragged,
      connect: connected,
      panSplit: pannedSplit,
    })
  })
}

// ツリーとディレクトリ構成図: 開くまで・パン・左右に同じブックを開いてのパン。
// ツリーは編集の道具ではホイールで紙が動かないので、1 つ目のステージの道具のボタン（tool）を押してハンドに替えてから測る
const OTHERS = [
  { name: "ツリー 節", id: "perf-tree", make: treeBook, tool: "編集ツール" },
  { name: "ディレクトリ 中身", id: "perf-dir", make: dirBook, tool: null },
]
const toHand = async (page: Page, tool: string | null) => {
  if (tool === null) return
  await page.getByRole("button", { name: tool }).first().click()
  await expect(page.getByRole("button", { name: "ハンドツール" }).first()).toBeVisible()
}
for (const o of OTHERS)
  for (const n of COUNTS) {
    test(`描き方: ${o.name} ${n}`, async ({ newPage, request }) => {
      const id = `${o.id}-${n}`
      const put = await request.put(`/api/books-for-test/${id}`, { data: { book: o.make(id, n), base: 0 } })
      expect(put.ok()).toBe(true)

      const single = await newPage()
      const openMs = await open(single, one(id), n)
      await toHand(single, o.tool)
      const panned = await pan(single)
      await single.close()

      const both = await newPage()
      const openSplitMs = await open(both, split(id), n * 2)
      await expect(both.locator("[data-stage]")).toHaveCount(2)
      await toHand(both, o.tool)
      const pannedSplit = await pan(both)
      await both.close()

      results.drawing.push({ book: `${o.name} ${n}`, openMs, openSplitMs, pan: panned, panSplit: pannedSplit })
    })
  }

test("アクション: AI の入口から箱と線を 250 まで足す", async ({ page, request }) => {
  const headers = await joinedAiAuth()
  await openFirstBook(page)
  const perform = async (body: Record<string, unknown>) => {
    const start = performance.now()
    const res = await request.post("/api/ai/perform", { headers, data: body })
    const ms = performance.now() - start
    const json = await res.json()
    expect(json, JSON.stringify(body)).toMatchObject({ ok: true })
    return { ms, result: json.result }
  }
  const n = Math.max(...COUNTS)
  const made = await perform({
    action: "@matomezu/base:book-create",
    args: { title: "速さ" },
  })
  const book = made.result.book as string
  const on = { book }
  const added = await perform({
    action: "@matomezu/base:page-add",
    args: {
      type: "@matomezu/drawing:drawing",
      title: "ページ 1",
      paper: "@matomezu/base:a3",
      orientation: "landscape",
    },
    on,
  })
  const pageId = added.result.page as string
  const places: number[] = []
  const ids: string[] = []
  for (let i = 0; i < n; i++) {
    const done = await perform({
      action: "@matomezu/paper:item-place",
      args: { item: "@matomezu/box:shape-nest-box", at: boxAt(i), ...BOX_SIZE, props: {} },
      on: { page: pageId },
    })
    places.push(done.ms)
    ids.push(done.result.item as string)
  }
  const connects: number[] = []
  for (let i = 0; i < n - 1; i++) {
    const done = await perform({
      action: "@matomezu/line:line-connect",
      args: { from: ids[i], to: ids[i + 1] },
      on: { page: pageId },
    })
    connects.push(done.ms)
  }
  for (const [i, upTo] of COUNTS.entries()) {
    const from = COUNTS[i - 1] ?? 0
    results.actions.push({
      range: `${from + 1}-${upTo}`,
      itemPlace: summary(places.slice(from, upTo)),
      lineConnect: summary(connects.slice(from, upTo)),
    })
  }
})

test("続けて書く: 大きい書庫で開いている図面に、AI が箱を続けて足す", async ({ newPage, request }) => {
  for (let i = 0; i < FOLLOW_BOOKS; i++) {
    const id = `perf-follow-${i}`
    const put = await request.put(`/api/books-for-test/${id}`, {
      data: { book: namedGridBook(id, `続きの本 ${i + 1}`, `${id}-p`, 10), base: 0 },
    })
    expect(put.ok()).toBe(true)
  }
  const headers = await joinedAiAuth()
  for (const [nth, { writes, gapMs }] of FOLLOW_WRITES.entries()) {
    const id = `perf-follow-${nth}`
    const page = await newPage()
    await open(page, bookScreenUrl(id, `${id}-p`), 10)
    const items = page.locator("[data-item]")
    const before = await items.count()
    const since = await startRecording(page)
    for (let i = 0; i < writes; i++) {
      const res = await request.post("/api/ai/perform", {
        headers,
        data: {
          action: "@matomezu/paper:item-place",
          args: { item: "@matomezu/box:shape-nest-box", at: boxAt(i + 20), ...BOX_SIZE, props: {} },
          on: { page: `${id}-p` },
        },
      })
      expect(await res.json()).toMatchObject({ ok: true })
      if (gapMs > 0) await page.waitForTimeout(gapMs)
    }
    await expect(items).toHaveCount(before + writes)
    await page.waitForTimeout(200)
    results.following.push({ writes, gapMs, follow: measured(await stopRecording(page, since)) })
    await page.close()
  }
})

test("書庫から開く: 参加者の AI の担当のチケットを増やしながら、書庫でブックを 2 回押して開く", async ({
  page: setup,
  newPage,
  request,
}) => {
  // 置いた物を読む口は画面 cookie を要るので、開いた窓の口で読む
  await setup.goto(CONTROL_CENTER_URL)
  for (let i = 0; i < LIBRARY_BOOKS; i++) {
    const id = `perf-library-${i}`
    const put = await request.put(`/api/books-for-test/${id}`, {
      data: { book: namedGridBook(id, `書庫の本 ${i + 1}`, `${id}-p`, 10), base: 0 },
    })
    expect(put.ok()).toBe(true)
  }
  const headers = await joinedAiAuth()
  const room = (
    await storedRecords<{ workroom?: string; state: string }>(setup.request, "@matomezu/base:participant")
  ).find(p => p.state === "joined")!.workroom!
  const perform = async (body: Record<string, unknown>) => {
    const res = await request.post("/api/ai/perform", { headers, data: body })
    const json = await res.json()
    expect(json, JSON.stringify(body)).toMatchObject({ ok: true })
    return json.result
  }
  type Project = { id: string; workingLane?: string; lanes: { kind: string; id?: string }[] }
  if ((await storedRecords<Project>(setup.request, "@matomezu/taskboard:project")).length === 0)
    await perform({ action: "@matomezu/taskboard:project-add", args: { name: "P" } })
  const project = (await storedRecords<Project>(setup.request, "@matomezu/taskboard:project"))[0]!
  // 作業中でないレーンに置く（担当のワークルームは空きのまま）
  const lane = project.lanes.find(l => l.kind === "lane" && l.id !== project.workingLane)!.id!
  let made = 0
  for (const tickets of LIBRARY_TICKETS) {
    for (; made < tickets; made++)
      await perform({
        action: "@matomezu/taskboard:ticket-add",
        args: { project: project.id, name: `チケット ${made + 1}`, lane, assignees: [room] },
      })
    const page = await newPage()
    await installProbe(page)
    await page.goto(CONTROL_CENTER_URL)
    await openLibraryScreen(page)
    const row = page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "書庫の本 1", exact: true })
    await expect(row).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(500)
    const since = await startRecording(page)
    await row.dblclick()
    await expect.poll(() => urlStages(page)[0]?.b).toBe("perf-library-0")
    await expect(page.locator("[data-stage]")).toHaveCount(1)
    await page.waitForTimeout(1000)
    const opened = measured(await stopRecording(page, since))
    await page.close()
    results.library.push({ tickets, books: LIBRARY_BOOKS, open: opened })
  }
})

const SIDE_PANEL_TIMES = 3 // 横断検索を開け閉めする回数

test("サイドパネル: 書庫の画面で横断検索の左サイドパネルを開け閉めする", async ({ page, request }) => {
  await page.goto(CONTROL_CENTER_URL)
  for (let i = 0; i < LIBRARY_BOOKS; i++) {
    const id = `perf-side-${i}`
    const put = await request.put(`/api/books-for-test/${id}`, {
      data: { book: namedGridBook(id, `横の本 ${i + 1}`, `${id}-p`, 10), base: 0 },
    })
    expect(put.ok()).toBe(true)
  }
  await installProbe(page)
  await page.goto(CONTROL_CENTER_URL)
  await openLibraryScreen(page)
  await expect(
    page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "横の本 1", exact: true }),
  ).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(500)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Performance.enable")
  const layoutSeconds = async () =>
    (await cdp.send("Performance.getMetrics")).metrics.find(m => m.name === "LayoutDuration")?.value ?? 0
  const side = page.getByRole("complementary", { name: "左サイドパネル" })
  const toggle = async (open: boolean) => {
    const before = await layoutSeconds()
    const since = await startRecording(page)
    if (open) await page.getByRole("button", { name: "横断検索" }).first().click()
    else await side.getByRole("button", { name: "左サイドパネルを閉じる" }).click()
    await expect(side).toHaveCount(open ? 1 : 0)
    await page.waitForTimeout(600) // 動きが終わるまで
    const m = measured(await stopRecording(page, since))
    return { ...m, layoutMs: Math.round(((await layoutSeconds()) - before) * 1000) }
  }
  for (let i = 0; i < SIDE_PANEL_TIMES; i++) {
    results.sidePanel.push({ move: "開く", ...(await toggle(true)) })
    results.sidePanel.push({ move: "閉じる", ...(await toggle(false)) })
  }
})

// 最初の画面から開いた書庫の画面の「フォルダ新規作成」で名前 title のフォルダを作り、作成を押してから書庫ホームにその行が出るまでの時間（ms。窓が中身を持たない物が在れば、常駐の答えを待って出る）
async function folderMade(page: Page, title: string) {
  await page.goto("/")
  await openLibraryScreen(page)
  await page.getByRole("button", { name: "フォルダ新規作成" }).click()
  await page.getByRole("dialog").getByRole("textbox").fill(title)
  const made = page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: title })
  const start = Date.now()
  await page.getByRole("dialog").getByRole("button", { name: "作成" }).click()
  await made.waitFor()
  return Date.now() - start
}

test("書庫の大きさ: ブックを増やしながら、小さなブックを開くまでと /api/data の大きさと JS ヒープと、フォルダを作って出るまでを測る", async ({
  newPage,
  request,
}) => {
  const target = "perf-size-target"
  expect(
    (await request.put(`/api/books-for-test/${target}`, { data: { book: gridBook(target, 10), base: 0 } })).ok(),
  ).toBe(true)
  let made = 0
  for (const books of SIZE_BOOKS) {
    for (; made < books; made++) {
      const id = `perf-size-${made}`
      const put = await request.put(`/api/books-for-test/${id}`, {
        data: { book: namedGridBook(id, `大きさの本 ${made + 1}`, `${id}-p`, SIZE_ITEMS), base: 0 },
      })
      expect(put.ok()).toBe(true)
    }
    const page = await newPage()
    // 窓が開くときに受けた /api/data（名乗る窓は窓の id を添え、中身を持たないページをページメタだけで受ける）
    const read = page.waitForResponse(r => new URL(r.url()).pathname === "/api/data")
    const openMs = await open(page, one(target), 10 + 9)
    const data = await read
    expect(data.ok()).toBe(true)
    const dataBytes = (await data.body()).length
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("HeapProfiler.collectGarbage")
    const heap = (await cdp.send("Runtime.getHeapUsage")) as { usedSize: number }
    const folderMs = await folderMade(page, `大きさのフォルダ ${books}`)
    await page.close()
    // もう 1 つの窓を開くまで（足したブックを、常駐がもう確かめた後）
    const again = await newPage()
    const againMs = await open(again, one(target), 10 + 9)
    await again.close()
    results.size.push({
      books,
      openMs,
      dataKB: Math.round(dataBytes / 1024),
      heapMB: Math.round(heap.usedSize / 1024 / 102.4) / 10,
      folderMs,
      againMs,
    })
  }
})

for (const n of MARKDOWN_LINES) {
  test(`マークダウン: 原文 ${n} 行`, async ({ newPage, request }) => {
    const id = `perf-markdown-${n}`
    const put = await request.put(`/api/books-for-test/${id}`, { data: { book: markdownBook(id, n), base: 0 } })
    expect(put.ok()).toBe(true)
    const page = await newPage()
    await installProbe(page)
    // 本文のあるページはプレビューだけで開くので、左右に並べてから（並べ方が画面の場所に入る）開き直すまでを測る
    await page.goto(one(id))
    await page.getByRole("toolbar", { name: "ペイン" }).getByRole("button", { name: "左右に並べる" }).click()
    await expect(page).toHaveURL(/pane-layout/)
    const started = Date.now()
    await page.reload()
    const field = page.getByRole("region", { name: "ソース" }).getByRole("textbox")
    await expect(field).toHaveValue(/見出し/, { timeout: 60_000 })
    await expect(page.getByRole("region", { name: "プレビュー" }).getByRole("heading").first()).toBeVisible()
    const openMs = Date.now() - started
    await page.waitForTimeout(500)
    await field.click()
    await page.keyboard.press(TO_TEXT_END)
    let since = await startRecording(page)
    await page.keyboard.type(TYPED)
    await page.waitForTimeout(200)
    const typed = measured(await stopRecording(page, since))
    // 先頭に書くと、後ろの全部のブロックの原文の中の位置がずれる
    await page.keyboard.press(TO_TEXT_START)
    since = await startRecording(page)
    await page.keyboard.type(TYPED)
    await page.waitForTimeout(200)
    const typedAtTop = measured(await stopRecording(page, since))
    await page.keyboard.press(TO_TEXT_START)
    const source = (await page.getByRole("region", { name: "ソース" }).boundingBox())!
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2)
    since = await startRecording(page)
    for (let i = 0; i < PAN_STEPS; i++) await page.mouse.wheel(0, 200)
    await page.waitForTimeout(200)
    const scrolled = measured(await stopRecording(page, since))
    const followed = await page
      .getByRole("region", { name: "プレビュー" })
      .locator("[data-markdown-document]")
      .evaluate(el => (el.closest("[class*=scroll]") as HTMLElement).scrollTop)
    expect(followed).toBeGreaterThan(0)
    await page.close()
    results.markdown.push({ book: `原文 ${n} 行`, openMs, typing: typed, typingAtTop: typedAtTop, scroll: scrolled })
  })
}

test.afterAll(({ browserName }) => {
  const sha = execSync("git rev-parse --short HEAD").toString().trim()
  const at = new Date().toISOString()
  const report = {
    at,
    commit: sha,
    browser: browserName,
    viewport: { width: 1280, height: 800 },
    panSteps: PAN_STEPS,
    dragSteps: DRAG_STEPS,
    ...results,
  }
  mkdirSync("e2e/.perf", { recursive: true })
  const file = `e2e/.perf/${at.replace(/[:.]/g, "-")}.json`
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`)
  const f = (s: { avg: number; p50: number; p95: number; max: number }) => `${s.avg}/${s.p50}/${s.p95}/${s.max}`
  type M = ReturnType<typeof measured>
  const redraws = (m: M) =>
    Object.entries(m.itemRedraws)
      .map(([s, c]) => `${s}:${c}`)
      .join(" ") || "0"
  const rows = results.drawing.flatMap(d => {
    const r = d as {
      book: string
      openMs: number
      openSplitMs: number
      pan: M
      drag?: M
      connect?: M & { drawnMs: number }
      panSplit: M
    }
    const ops: [string, M, number | null, number | null][] = [
      ["パン", r.pan, r.openMs, null],
      ...(r.drag ? [["ドラッグ", r.drag, null, null] as [string, M, null, null]] : []),
      ...(r.connect ? [["線を引く", r.connect, null, r.connect.drawnMs] as [string, M, null, number]] : []),
      ["左右でパン", r.panSplit, r.openSplitMs, null],
    ]
    return ops.map(([what, m, openMs, drawnMs]) => ({
      ブック: r.book,
      操作: what,
      "開くまで ms": openMs ?? "",
      "離して描くまで ms": drawnMs ?? "",
      "1コマ ms 平均/中央/95%/最大": f(m.frame),
      "長い処理 回/ms": `${m.longTasks.count}/${m.longTasks.total}`,
      コミット: m.commits,
      描き直したコンポーネント: m.renders,
      "描き直した図の要素（ステージ:数）": redraws(m),
    }))
  })
  // -g で一部だけ流したときは、流した方の表だけを出す
  if (rows.length > 0) {
    console.log("\n描き方")
    console.table(rows)
  }
  if (results.actions.length > 0) {
    console.log("\nアクション（1 回の perform の ms 平均/中央/95%/最大）")
    console.table(
      results.actions.map(a => {
        const r = a as { range: string; itemPlace: M["frame"]; lineConnect: M["frame"] }
        return { 何個目: r.range, "item-place": f(r.itemPlace), "line-connect": f(r.lineConnect) }
      }),
    )
  }
  if (results.library.length > 0) {
    console.log(`\n書庫から開く（参加者の AI 1 人・書庫ホームのブック ${LIBRARY_BOOKS} 冊。2 回押して開く）`)
    console.table(
      results.library.map(d => {
        const r = d as { tickets: number; open: M }
        return {
          チケット: r.tickets,
          "操作の応答 ms（押すごと）": r.open.interactions.join(" / "),
          "長い処理 回/ms": `${r.open.longTasks.count}/${r.open.longTasks.total}`,
          コミット: r.open.commits,
          描き直したコンポーネント: r.open.renders,
        }
      }),
    )
  }
  if (results.sidePanel.length > 0) {
    console.log(`\n横断検索の左サイドパネル（書庫の画面。書庫ホームのブック ${LIBRARY_BOOKS} 冊）`)
    console.table(
      results.sidePanel.map(d => {
        const r = d as M & { move: string; layoutMs: number }
        return {
          動き: r.move,
          "コマ ms avg/p50/p95/max": f(r.frame),
          "長い処理 回/ms": `${r.longTasks.count}/${r.longTasks.total}`,
          "並べ直し ms": r.layoutMs,
          "操作の応答 ms": r.interactions.join(" / "),
        }
      }),
    )
  }
  if (results.size.length > 0) {
    console.log(`\n書庫の大きさ（置いたブックは 1 冊に箱 ${SIZE_ITEMS} のページ 1 枚。開くのは箱 10 のブック）`)
    console.table(
      results.size.map(d => {
        const r = d as {
          books: number
          openMs: number
          dataKB: number
          heapMB: number
          folderMs: number
          againMs: number
        }
        return {
          ブック: r.books,
          "開くまで ms": r.openMs,
          "/api/data KB": r.dataKB,
          "JS ヒープ MB": r.heapMB,
          "フォルダが出るまで ms": r.folderMs,
          "もう 1 つ開くまで ms": r.againMs,
        }
      }),
    )
  }
  if (results.following.length > 0) {
    console.log(`\n続けて書く（書庫ホームのブック ${FOLLOW_BOOKS} 冊。開いている図面に AI が箱を足す）`)
    console.table(
      results.following.map(d => {
        const r = d as { writes: number; gapMs: number; follow: M }
        return {
          足した箱: r.writes,
          "空けた時間 ms": r.gapMs,
          "1コマ ms 平均/中央/95%/最大": f(r.follow.frame),
          "長い処理 回/ms": `${r.follow.longTasks.count}/${r.follow.longTasks.total}`,
          コミット: r.follow.commits,
          描き直したコンポーネント: r.follow.renders,
        }
      }),
    )
  }
  if (results.markdown.length > 0) {
    console.log(`\nマークダウン（書くのは ${[...TYPED].length} 字を 1 字ずつ、スクロールはホイール ${PAN_STEPS} 回）`)
    console.table(
      results.markdown.flatMap(d => {
        const r = d as { book: string; openMs: number; typing: M; typingAtTop: M; scroll: M }
        return [
          ["末尾に書く", r.typing, r.openMs],
          ["先頭に書く", r.typingAtTop, null],
          ["スクロール", r.scroll, null],
        ].map(([what, m, openMs]) => ({
          ブック: r.book,
          操作: what as string,
          "開くまで ms": (openMs as number | null) ?? "",
          "1コマ ms 平均/中央/95%/最大": f((m as M).frame),
          "長い処理 回/ms": `${(m as M).longTasks.count}/${(m as M).longTasks.total}`,
          コミット: (m as M).commits,
          描き直したコンポーネント: (m as M).renders,
        }))
      }),
    )
  }
  console.log(`書き出した: ${file}`)
})
