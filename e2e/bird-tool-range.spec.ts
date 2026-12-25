// 鳥ツールで物の無い所を囲むと、囲んだ所を含む画面（ダイアログ・書庫のスクリーンなど）の画面レコードに付ける伝言のスタンドが出て、
// 付けた伝言の吹き出しは囲んだ所のそばに出る（区画の中身に対する割合で持つので、スクロールすると一緒に動く）
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"
import { addList } from "./helpers/list"
import { noteText, tellStand } from "./helpers/note"
import { onPaper } from "./helpers/paper"
import { libraryTree } from "./helpers/scrap"
import { storedRecords } from "./helpers/stored"
import { picker, pickTool } from "./helpers/tool-picker"
import { CONTROL_CENTER_URL, openFirstBook } from "./helpers/url"

// 物の無い所 at で右ボタンを長押しし、右プレスメニューから鳥ツールにする
async function pickBird(page: Page, at: { x: number; y: number }) {
  await page.mouse.move(at.x, at.y)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await pickTool(page, "鳥ツール")
  await expect(picker(page)).toHaveCount(0)
}

// from から to まで、押したまま動かして囲む
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 })
  await page.mouse.move(to.x, to.y, { steps: 4 })
  await page.mouse.up()
}

test("ダイアログの物の無い所を鳥ツールで囲むと、ダイアログの画面レコードに伝言が付き、吹き出しが囲んだ所のそばに出る", async ({
  page,
}) => {
  await joinedAiAuth()
  await openFirstBook(page)
  const at = await onPaper(page, 600, 400)
  await page.mouse.click(at.x, at.y, { button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "基本設定…" }).click()
  const dialog = page.getByRole("dialog", { name: "基本設定" })
  await expect(dialog).toBeVisible()
  const head = (await dialog.getByRole("heading").boundingBox())!
  await pickBird(page, { x: head.x + head.width + 40, y: head.y + head.height / 2 })
  const content = (await dialog.locator("[data-screen-region]").first().boundingBox())!
  const from = { x: content.x + content.width - 14, y: content.y + 4 }
  await drag(page, from, { x: from.x + 8, y: from.y + 8 })
  await expect(tellStand(page)).toBeVisible()
  await noteText(tellStand(page)).fill("ここの余白")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("ここの余白")
  const before = (await bubble.boundingBox())!.y
  expect(Math.abs(before - from.y)).toBeLessThan(48)
  const records = await storedRecords<{ about: { kind: string; id: string } }>(
    page.request,
    "@matomezu/base:screen-record",
  )
  expect(records.map(r => r.about.kind)).toEqual(["dialog"])
})

test("ダイアログの物の無い所を囲んで「示す」で付けたマークの鳥が、囲んだ所の上の辺に出る", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await joinedAiAuth()
  await openFirstBook(page)
  const at = await onPaper(page, 600, 400)
  await page.mouse.click(at.x, at.y, { button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "基本設定…" }).click()
  const dialog = page.getByRole("dialog", { name: "基本設定" })
  await expect(dialog).toBeVisible()
  const head = (await dialog.getByRole("heading").boundingBox())!
  await pickBird(page, { x: head.x + head.width + 40, y: head.y + head.height / 2 })
  const content = (await dialog.locator("[data-screen-region]").first().boundingBox())!
  const from = { x: content.x + content.width - 14, y: content.y + 4 }
  await drag(page, from, { x: from.x + 8, y: from.y + 8 })
  await tellStand(page).getByRole("button", { name: "示す", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bird = dialog.getByRole("button", { name: "e2eへのマーク", exact: true })
  await expect(bird).toHaveCount(1)
  const stood = (await bird.boundingBox())!
  expect(Math.abs(stood.y + stood.height - from.y)).toBeLessThan(12)
})

test("タブのあるダイアログで囲んで付けた伝言の吹き出しは、ほかのタブでは消え、元のタブに戻ると出る", async ({
  page,
}) => {
  await joinedAiAuth()
  await openFirstBook(page)
  const at = await onPaper(page, 600, 400)
  await page.mouse.click(at.x, at.y, { button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "基本設定…" }).click()
  const dialog = page.getByRole("dialog", { name: "基本設定" })
  const tabs = dialog.getByRole("tab")
  await expect(tabs).toHaveCount(2)
  const first = (await tabs.nth(0).textContent())!
  const head = (await dialog.getByRole("heading").boundingBox())!
  await pickBird(page, { x: head.x + head.width + 40, y: head.y + head.height / 2 })
  // タブの中身の下の空いた所（右上はページをロックするボタン）
  const panel = (await dialog.getByRole("tabpanel").boundingBox())!
  const from = { x: panel.x + panel.width - 30, y: panel.y + panel.height - 16 }
  await drag(page, from, { x: from.x + 8, y: from.y + 8 })
  await noteText(tellStand(page)).fill("タブの中")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("タブの中")
  await tabs.nth(1).click()
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true")
  await expect(bubble).toHaveCount(0)
  await dialog.getByRole("tab", { name: first }).click()
  await expect(bubble).toContainText("タブの中")
})

test("コントロールセンターの中の書庫の物の無い所を囲むと、書庫のスクリーンの画面レコードに伝言が付き、開き直しても吹き出しが出る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinedAiAuth()
  await openLibraryScreen(page)
  const list = (await page.getByRole("list", { name: "書庫 の中身" }).boundingBox())!
  const empty = { x: list.x + list.width - 30, y: list.y + list.height - 30 }
  await pickBird(page, empty)
  await drag(page, empty, { x: empty.x + 12, y: empty.y + 12 })
  await expect(tellStand(page)).toBeVisible()
  await noteText(tellStand(page)).fill("書庫のここ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("書庫のここ")
  const records = await storedRecords<{ about: { kind: string; id: string } }>(
    page.request,
    "@matomezu/base:screen-record",
  )
  expect(records.map(r => r.about)).toEqual([{ kind: "screen", id: "@matomezu/base:library-screen" }])
  await page.reload()
  await openLibraryScreen(page)
  await expect(page.getByRole("button", { name: "伝言を開く" })).toContainText("書庫のここ")
})

test("書庫で囲んで付けた伝言の吹き出しは、ほかのフォルダを開くと消え、元のフォルダに戻ると出る", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinedAiAuth()
  await openLibraryScreen(page)
  // どのフォルダを開いても残る、場所の並びの右の空いた所を囲む（区画は書庫のビュー）
  const path = (await page.getByRole("navigation", { name: "場所" }).boundingBox())!
  const empty = { x: path.x + path.width - 30, y: path.y + path.height / 2 - 4 }
  await pickBird(page, empty)
  await drag(page, empty, { x: empty.x + 8, y: empty.y + 8 })
  await noteText(tellStand(page)).fill("書庫のここ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  const records = await storedRecords<{ about: { kind: string; id: string } }>(
    page.request,
    "@matomezu/base:screen-record",
  )
  expect(records.map(r => r.about)).toEqual([{ kind: "screen", id: "@matomezu/base:library-screen" }])
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("書庫のここ")
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  await tree.getByRole("button", { name: "ゴミ箱", exact: true }).click()
  await expect(page.getByRole("navigation", { name: "場所" })).toContainText("ゴミ箱")
  await expect(bubble).toHaveCount(0)
  await tree.getByRole("button", { name: "書庫", exact: true }).click()
  await expect(bubble).toContainText("書庫のここ")
})

test("高さを決めたダイアログの中身を囲んで付けた伝言の吹き出しは、中身をスクロールすると一緒に動く", async ({
  page,
}) => {
  await joinedAiAuth()
  await openFirstBook(page)
  const list = await addList(page, "やること")
  await page.setViewportSize({ width: 1280, height: 220 }) // ダイアログが窓に収まらず、中身がスクロールする高さ
  await list.getByText("やること").dblclick()
  const dialog = page.getByRole("dialog", { name: "リストの編集" })
  await expect(dialog).toBeVisible()
  const region = dialog.locator("[data-screen-region]").first()
  expect(await region.evaluate(el => el.scrollHeight > el.clientHeight + 40)).toBe(true)
  const head = (await dialog.getByRole("heading").boundingBox())!
  await pickBird(page, { x: head.x + head.width + 40, y: head.y + head.height / 2 })
  const content = (await region.boundingBox())!
  const from = { x: content.x + content.width - 30, y: content.y + 60 }
  await drag(page, from, { x: from.x + 8, y: from.y + 8 })
  await expect(tellStand(page)).toBeVisible()
  await noteText(tellStand(page)).fill("スクロールの中")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("スクロールの中")
  const before = (await bubble.boundingBox())!.y
  await region.evaluate(el => {
    el.scrollTop = 30
  })
  await expect.poll(async () => Math.round((await bubble.boundingBox())?.y ?? 0)).toBe(Math.round(before - 30))
  // 囲んだ所が中身の見える所の外へ出れば、吹き出しは見出しの上に残らず、マークポインタに替わって見える所の上の縁に寄って付いて行く（ほかの物の吹き出しと同じ）。
  // 窓をさらに低くして一番下まで送れば、中身の高さによらず囲んだ所（上から 60px）は外へ出る
  await page.setViewportSize({ width: 1280, height: 160 })
  await region.evaluate(el => {
    el.scrollTop = el.scrollHeight
  })
  const seen = (await region.boundingBox())!
  const pointer = page.locator("[data-mark-pointer]")
  await expect(pointer).toBeVisible()
  await expect(bubble).toHaveCount(0)
  await expect.poll(async () => (await pointer.boundingBox())!.y).toBeGreaterThanOrEqual(seen.y - 1)
  // 押すと、囲んだ所まで中身が戻って吹き出しが出る
  await pointer.click()
  await expect(bubble).toHaveCount(1)
  await expect(pointer).toHaveCount(0)
})

test("高さを決めないダイアログが窓より高く、ダイアログごとスクロールしても、囲んだ所の吹き出しは一緒に動く", async ({
  page,
}) => {
  await joinedAiAuth()
  await openFirstBook(page)
  const at = await onPaper(page, 600, 400)
  await page.mouse.click(at.x, at.y, { button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "基本設定…" }).click()
  const dialog = page.getByRole("dialog", { name: "基本設定" })
  await expect(dialog).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 260 })
  const scroller = await dialog.evaluateHandle(d => {
    for (let el: Element | null = d.querySelector("[data-screen-region]"); el; el = el.parentElement)
      if (el.scrollHeight > el.clientHeight + 20 && getComputedStyle(el).overflowY !== "visible") return el
    return null
  })
  expect(await scroller.evaluate(el => el !== null)).toBe(true)
  const head = (await dialog.getByRole("heading").boundingBox())!
  await pickBird(page, { x: head.x + head.width + 40, y: head.y + head.height / 2 })
  const content = (await dialog.locator("[data-screen-region]").first().boundingBox())!
  const from = { x: content.x + content.width - 14, y: content.y + 4 }
  await drag(page, from, { x: from.x + 8, y: from.y + 8 })
  await expect(tellStand(page)).toBeVisible()
  await noteText(tellStand(page)).fill("高いダイアログ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("高いダイアログ")
  const before = (await bubble.boundingBox())!.y
  await scroller.evaluate(el => {
    el!.scrollTop = 20
  })
  await expect.poll(async () => Math.round((await bubble.boundingBox())?.y ?? 0)).toBe(Math.round(before - 20))
})

test("郵便箱を出してから書庫のサンプルを囲むと、伝言は後ろに隠れた郵便箱でなく書庫に付き、郵便箱に替えると吹き出しは消える", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinedAiAuth()
  await page.getByRole("button", { name: "郵便箱", exact: true }).click()
  await expect(page.getByRole("region", { name: "郵便箱" })).toBeVisible()
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "サンプル" }).dblclick()
  const heading = page.getByRole("heading", { name: "フローチャート" })
  await heading.scrollIntoViewIfNeeded()
  const h = (await heading.boundingBox())!
  const empty = { x: h.x + h.width - 40, y: h.y + 4 }
  await pickBird(page, empty)
  await drag(page, empty, { x: empty.x + 12, y: empty.y + 8 })
  await noteText(tellStand(page)).fill("サンプルのここ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("サンプルのここ")
  const records = await storedRecords<{ about: { kind: string; id: string } }>(
    page.request,
    "@matomezu/base:screen-record",
  )
  expect(records.map(r => r.about)).toEqual([{ kind: "screen", id: "@matomezu/base:library-screen" }])
  await page.getByRole("button", { name: "郵便箱", exact: true }).click()
  await expect(page.getByRole("region", { name: "郵便箱" })).toBeVisible()
  await expect(bubble).toHaveCount(0)
})

test("サンプルに付けた伝言の吹き出しは、付けたときのタイプを見ている間だけ出て、並びをスクロールすると囲んだ所と一緒に動く", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1000, height: 440 })
  await page.goto("/")
  await joinedAiAuth()
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "サンプル" }).dblclick()
  const types = libraryTree(page).locator("[data-shown-row]")
  const flowchart = types.filter({ hasText: /^フローチャート$/ })
  await flowchart.click()
  const heading = page.getByRole("heading", { name: "フローチャート" })
  await expect(page.locator("section:has(> ul [data-example]) > h3")).toHaveCount(1)
  const h = (await heading.boundingBox())!
  const empty = { x: h.x + h.width - 40, y: h.y + 4 }
  await pickBird(page, empty)
  await drag(page, empty, { x: empty.x + 12, y: empty.y + 8 })
  await noteText(tellStand(page)).fill("このタイプのここ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("このタイプのここ")
  await page.screenshot({ path: "test-results/sample-note-type.png" })

  // スクロールすると、見出しと同じだけ動く（囲んだ所が見える範囲を出ない分だけ送る）
  const list = await heading.evaluateHandle(el => el.closest("[data-screen-region]")!)
  const before = (await bubble.boundingBox())!.y
  await list.evaluate(el => el.scrollTo(0, 16))
  expect(await list.evaluate(el => el.scrollTop)).toBe(16)
  await expect.poll(async () => Math.round((await bubble.boundingBox())?.y ?? 0)).toBe(Math.round(before - 16))
  await list.evaluate(el => el.scrollTo(0, 0))

  // ほかのタイプ・作例では出ず、戻ると出る
  await types
    .filter({ hasNotText: /^フローチャート$/ })
    .first()
    .click()
  await expect(heading).toHaveCount(0)
  await expect(bubble).toHaveCount(0)
  await page.screenshot({ path: "test-results/sample-note-other-type.png" })
  await flowchart.click()
  await expect(bubble).toContainText("このタイプのここ")
  await page.locator("[data-example]").first().click()
  await expect(page.locator("[data-example-look]")).toBeVisible()
  await expect(bubble).toHaveCount(0)
})
