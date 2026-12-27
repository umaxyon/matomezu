// ワーカーブックを開く口: 参加者一覧の行の、本を頭に付けたチケット番号の行と、書庫のワーカーブックの行と、チケットのナレッジの「作業ブック」。
// ページが無い間は押せない。番号の行はクリックで「開く／分割で開く」を出し、分割で開くとコントロールセンターの下にブックスクリーンが入る。ダブルクリックは全画面で開く。
// 窓が低いと、番号の行のクリックで全画面で開く。書庫の行はクリックで 2 択を出す。「作業ブック」はクリックで右を本文からページの一覧に替え（もう一度押しても閉じない）、ダブルクリックで全画面で開く
import { expect, test } from "./fixtures"
import { aiPerform, joinParticipant, userPerform } from "./helpers/ai"
import { expectHeadAligned, expectTailAligned } from "./helpers/book-name"
import { openLibraryScreen } from "./helpers/library"
import { animationsDone } from "./helpers/motion"
import { onPaper } from "./helpers/paper"
import { CONTROL_CENTER_URL, ticketUrl } from "./helpers/url"

const NOW = "2026-11-23T00:00:00.000Z"
// 利用者として行うアクションの、言葉と時刻
const AT_NOW = { lang: "ja", now: NOW }

test("チケットのワーカーブックは、ページが足されると参加者一覧の番号の行と「作業ブック」から開ける", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const made = await userPerform(
    page,
    "@matomezu/taskboard:project-add",
    { name: "P", prefix: "W-" },
    undefined,
    AT_NOW,
  )
  const added = await userPerform(
    page,
    "@matomezu/taskboard:ticket-add",
    {
      project: made.result?.project ?? "",
      name: "資料を見る口",
      lane: "unsorted",
      body: "",
    },
    undefined,
    AT_NOW,
  )
  const ticket = added.result?.ticket ?? ""
  const ai = (await joinParticipant(page, "しらべ", { now: NOW })).headers
  const started = await aiPerform(
    page,
    { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: ticket } },
    ai,
  )
  expect(started, JSON.stringify(started)).toMatchObject({ ok: true })

  // ページが無い間は、番号の行を押せない
  const row = page.locator("[data-workroom]").filter({ hasText: "しらべ" })
  const line = row.locator("[data-current-line]")
  await expect(line).toContainText("W-")
  await expect(line).toBeDisabled()

  const page1 = await aiPerform(
    page,
    {
      action: "@matomezu/base:worker-page-add",
      args: { type: "@matomezu/drawing:drawing", title: "作業のメモ" },
    },
    ai,
  )
  expect(page1, JSON.stringify(page1)).toMatchObject({ ok: true })
  await expect(line).toBeEnabled()

  // クリックで 2 択。分割で開くと、コントロールセンターの下にブックスクリーンが入る（参加者一覧は見えたまま）
  await line.click()
  await page.getByRole("menuitem", { name: "分割で開く" }).click()
  await expect(page.getByText("作業のメモ").first()).toBeVisible()
  await expect(line).toBeVisible()
  await animationsDone(page)
  await page.screenshot({ path: "test-results/worker-book-split.png" })

  // チケットのナレッジの「作業ブック」: クリックで右にページの一覧、ダブルクリックで全画面で開く
  await page.goto(ticketUrl(ticket))
  const history = page.locator("[data-work-book]")
  await expect(history).toBeEnabled()
  await history.click()
  const list = page.getByRole("region", { name: "作業ブック" })
  await expect(list.locator("[data-worker-page]")).toHaveText("作業のメモ")
  await animationsDone(page)
  await page.screenshot({ path: "test-results/worker-book-history.png" })
  await list.locator("[data-worker-page]").click()
  await expect(page.getByRole("menuitem", { name: "開く", exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  // ページの一覧に［閉じる］は無く、もう一度押しても閉じない。「本文」を押すと本文に入れ替わり、本文ももう一度押しても閉じない
  await expect(list.getByRole("button", { name: "閉じる" })).toHaveCount(0)
  await history.click()
  await expect(list).toHaveAttribute("data-open", "true")
  const body = page.getByRole("region", { name: "本文", exact: true })
  await page.getByRole("button", { name: "本文", exact: true }).click()
  await expect(body).toHaveAttribute("data-open", "true")
  await expect(page.getByRole("region", { name: "作業ブック", exact: true, includeHidden: true })).toHaveAttribute(
    "data-open",
    "false",
  )
  await page.getByRole("button", { name: "本文", exact: true }).click()
  await expect(body).toHaveAttribute("data-open", "true")
  await history.dblclick()
  await expect(page.locator("[data-work-book]")).toBeHidden()
  await expect(page.getByText("作業のメモ").first()).toBeVisible()
})

test("ワーカーブックは、番号の行のダブルクリックで全画面で開き、書庫の行のクリックで 2 択を出す。窓が低いと、番号の行のクリックで全画面で開く", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  // チケットの無い AI のページは、ワークルーム自身のワーカーブックに入る
  const ai = (await joinParticipant(page, "ひま", { now: NOW })).headers
  const added = await aiPerform(
    page,
    { action: "@matomezu/base:worker-page-add", args: { type: "@matomezu/drawing:drawing", title: "空きのメモ" } },
    ai,
  )
  expect(added, JSON.stringify(added)).toMatchObject({ ok: true })
  const line = page.locator("[data-workroom]").filter({ hasText: "ひま" }).locator("[data-current-line]")
  await expect(line).toContainText("（管理中）") // 1 人目のワーカーは受け入れで管理者になる

  // ダブルクリックは 2 択を出さずに全画面で開く
  await line.dblclick()
  await expect(page.getByRole("menuitem", { name: "分割で開く" })).toHaveCount(0)
  await expect(line).toBeHidden()
  await expect(page.getByText("空きのメモ").first()).toBeVisible()

  // 書庫のワーカーブックの行: クリックで 2 択
  await page.goto(CONTROL_CENTER_URL)
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "ワークルーム" }).dblclick()
  await page.getByRole("list", { name: "ワークルーム の中身" }).getByRole("button", { name: "ひま" }).dblclick()
  await page.getByRole("list", { name: "ひま の中身" }).getByRole("button", { name: "ひま", exact: true }).click()
  await expect(page.getByRole("menuitem", { name: "分割で開く" })).toBeVisible()
  await page.keyboard.press("Escape")

  // 窓が低い（分けて並べない）と、番号の行のクリックで 2 択を出さずに全画面で開く
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto(CONTROL_CENTER_URL)
  await expect(line).toBeVisible()
  await line.click()
  await expect(line).toBeHidden()
  await expect(page.getByRole("menuitem", { name: "分割で開く" })).toHaveCount(0)
  await expect(page.getByText("空きのメモ").first()).toBeVisible()
})

test("書庫の検索は、チケットの番号と名前・ページの名前でワーカーブックの物を作業履歴に出す。クリックで 2 択、Enter で全画面で開く", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const made = await userPerform(
    page,
    "@matomezu/taskboard:project-add",
    { name: "P", prefix: "S-" },
    undefined,
    AT_NOW,
  )
  const added = await userPerform(
    page,
    "@matomezu/taskboard:ticket-add",
    {
      project: made.result?.project ?? "",
      name: "検索で見つける",
      lane: "unsorted",
      body: "",
    },
    undefined,
    AT_NOW,
  )
  const ai = (await joinParticipant(page, "さがし", { now: NOW })).headers
  await aiPerform(
    page,
    { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: added.result?.ticket ?? "" } },
    ai,
  )
  const page1 = await aiPerform(
    page,
    { action: "@matomezu/base:worker-page-add", args: { type: "@matomezu/drawing:drawing", title: "見つける絵" } },
    ai,
  )
  expect(page1, JSON.stringify(page1)).toMatchObject({ ok: true })

  await openLibraryScreen(page)
  const field = page.getByRole("textbox", { name: "名前で検索" })
  const history = page.getByRole("list", { name: "作業履歴" })
  // チケットの名前に当たると、ブックの行は番号とチケットの名前。クリックで 2 択
  await field.fill("検索で見つける")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("status").filter({ hasText: "「検索で見つける」を含む名前:" })).toHaveText(
    "「検索で見つける」を含む名前: 1 件",
  )
  const book = history.getByRole("button", { name: /S-0001/ })
  await expect(book).toContainText("検索で見つける")
  await book.click()
  await expect(page.getByRole("menuitem", { name: "分割で開く" })).toBeVisible()
  await page.keyboard.press("Escape")

  // ページの名前に当たると、ページの行。Enter で全画面で開く
  await field.fill("見つける絵")
  await page.keyboard.press("Enter")
  const row = history.getByRole("button", { name: /見つける絵/ })
  await expect(row).toContainText("S-0001 検索で見つける")
  await row.focus()
  await page.keyboard.press("Enter")
  await expect(field).toBeHidden()
  await expect(page.getByText("見つける絵").first()).toBeVisible()
})

test("ワーカーブックの下の行は、名前の枠の中の名前の前に作業しているワークルームの鳥を出し、置き場所の本の絵は出さない。鳥を押すと書庫でその作業机を開いてワーカーブックを選ぶ。指になるのは鳥だけ。ワークルーム自身のブックには半券を出さない", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const ai = (await joinParticipant(page, "とり", { now: NOW })).headers
  const added = await aiPerform(
    page,
    { action: "@matomezu/base:worker-page-add", args: { type: "@matomezu/drawing:drawing", title: "鳥のメモ" } },
    ai,
  )
  expect(added, JSON.stringify(added)).toMatchObject({ ok: true })
  await page.locator("[data-workroom]").filter({ hasText: "とり" }).locator("[data-current-line]").dblclick()
  await expect(page.getByText("鳥のメモ").first()).toBeVisible()
  await expect(page.locator("[data-worker-birds]")).toHaveAttribute("title", "とり")
  await expect(page.locator("[data-book-name] [data-worker-birds]")).toHaveCount(1)
  await expect(page.getByRole("button", { name: /^置き場所/ })).toHaveCount(0)
  const birds = page.locator("[data-worker-birds]")
  const cursor = (l: typeof birds) => l.evaluate(e => getComputedStyle(e).cursor)
  expect(await cursor(birds)).toBe("pointer")
  expect(await cursor(page.locator("[data-book-name] button[aria-haspopup]"))).toBe("default")
  await expectHeadAligned(page.locator("[data-book-name]"), birds)
  await expect(page.locator("[data-book-place]")).toHaveCount(0)
  await expect(page.locator("[data-book-name]").getByRole("button", { name: /へ$/ })).toHaveCount(0)
  await birds.click()
  const desk = page.getByRole("list", { name: "とり の中身" })
  await expect(desk.getByRole("button", { name: "とり", exact: true })).toHaveAttribute("aria-pressed", "true")
})

test("チケットのワーカーブックの下の行は、名前の枠の中の名前のすぐ後ろに、そのチケットへの半券を出す。押すとチケットスクリーンでそのチケットを開く", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const made = await userPerform(
    page,
    "@matomezu/taskboard:project-add",
    { name: "P", prefix: "H-" },
    undefined,
    AT_NOW,
  )
  const added = await userPerform(
    page,
    "@matomezu/taskboard:ticket-add",
    { project: made.result?.project ?? "", name: "半券の行き先", lane: "unsorted", body: "" },
    undefined,
    AT_NOW,
  )
  const ai = (await joinParticipant(page, "はんけん", { now: NOW })).headers
  await aiPerform(
    page,
    { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: added.result?.ticket ?? "" } },
    ai,
  )
  const page1 = await aiPerform(
    page,
    { action: "@matomezu/base:worker-page-add", args: { type: "@matomezu/drawing:drawing", title: "メモ" } },
    ai,
  )
  expect(page1, JSON.stringify(page1)).toMatchObject({ ok: true })
  await page.locator("[data-workroom]").filter({ hasText: "はんけん" }).locator("[data-current-line]").dblclick()
  await expect(page.getByText("メモ").first()).toBeVisible()
  const frame = page.locator("[data-book-name]")
  const stub = frame.getByRole("button", { name: "チケット「H-0001」へ", exact: true })
  await expect(stub).toHaveAttribute("title", "チケット「H-0001」へ")
  await animationsDone(page)
  await expectTailAligned(frame, stub)
  await stub.click()
  await expect(page.getByRole("region", { name: "チケット" }).first()).toBeVisible()
  await expect(page.getByText("半券の行き先").first()).toBeVisible()
})

test("チケットのワーカーブックのページの名前を、チケットの番号で始まる名前に変えようとすると、断りをトーストに出し、ダイアログは開いたまま", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const made = await userPerform(
    page,
    "@matomezu/taskboard:project-add",
    { name: "P", prefix: "N-" },
    undefined,
    AT_NOW,
  )
  const added = await userPerform(
    page,
    "@matomezu/taskboard:ticket-add",
    {
      project: made.result?.project ?? "",
      name: "名前の写し",
      lane: "unsorted",
      body: "",
    },
    undefined,
    AT_NOW,
  )
  const ai = (await joinParticipant(page, "なまえ", { now: NOW })).headers
  await aiPerform(
    page,
    { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: added.result?.ticket ?? "" } },
    ai,
  )
  const page1 = await aiPerform(
    page,
    { action: "@matomezu/base:worker-page-add", args: { type: "@matomezu/drawing:drawing", title: "メモ" } },
    ai,
  )
  expect(page1, JSON.stringify(page1)).toMatchObject({ ok: true })
  await page.locator("[data-workroom]").filter({ hasText: "なまえ" }).locator("[data-current-line]").dblclick()
  await expect(page.getByText("メモ").first()).toBeVisible()
  await animationsDone(page)
  const empty = await onPaper(page, 300, 300)
  await page.mouse.click(empty.x, empty.y, { button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "基本設定…" }).click()
  const dialog = page.getByRole("dialog", { name: "基本設定" })
  await dialog.getByLabel("名前").fill("N-0001 メモ")
  await dialog.getByLabel("名前").press("Enter")
  await expect(page.getByText("ページ名をブック名で始めることは出来ません")).toBeVisible()
  await expect(dialog.getByLabel("名前")).toHaveValue("N-0001 メモ")
  await dialog.getByLabel("名前").fill("[N-0001] メモ")
  await dialog.getByLabel("名前").press("Enter")
  await expect(page.getByText("ページ名をブック名で始めることは出来ません")).toHaveCount(0)
  await dialog.getByRole("button", { name: "閉じる" }).click()
  await expect(dialog).toBeHidden()
})
