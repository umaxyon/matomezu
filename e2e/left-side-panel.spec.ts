// 左サイドパネル: 窓の左に出し、画面ごと右へ押し縮める。開いたまま、ブックやカレントスクリーンが替わっても閉じず、外を押しても閉じない。
// ここでは、コントロールセンターの虫メガネで横断検索のタブを開いてから、ブラウザの戻るでブックスクリーンへ戻って確かめる
import type { Page } from "@playwright/test"
import { expect, joinedAiAuth, test } from "./fixtures"
import { aiPerform, aiView, allowAiShow } from "./helpers/ai"
import { leftSidePanel } from "./helpers/side-panel"
import { splitWith } from "./helpers/split"
import { pickFromMenu } from "./helpers/stage-menu"
import { openFirstBook } from "./helpers/url"

const CENTER = "コントロールセンター"

// コントロールセンターの虫メガネで、左サイドパネルに横断検索を開く
async function openFromCenter(page: Page) {
  await pickFromMenu(page, CENTER)
  await expect(page.getByRole("heading", { name: CENTER })).toBeVisible()
  await page.getByRole("button", { name: "横断検索" }).click()
  await expect(leftSidePanel(page)).toBeVisible()
}

// ブラウザの戻るで、コントロールセンターからブックスクリーンへ戻る
async function backToBook(page: Page) {
  await page.goBack()
  await expect(page.getByRole("heading", { name: CENTER })).toBeHidden()
}

test("開いているブックが替わっても、左サイドパネルは閉じない", async ({ page }) => {
  const ai = await joinedAiAuth()
  await allowAiShow(page)
  await openFirstBook(page)
  await page.bringToFront()
  await aiView(page, ai)
  const made = await aiPerform(page, { action: "@matomezu/base:book-create", args: { title: "ほかの" } }, ai)
  await openFromCenter(page)
  await backToBook(page)
  await expect(leftSidePanel(page)).toBeVisible()
  await page.request.post("/api/ai/show", { headers: ai, data: { book: made.result.book } })
  await expect(page.getByRole("tablist", { name: "ほかの" })).toBeVisible()
  await expect(leftSidePanel(page)).toBeVisible()
})

test("分けているとき左サイドパネルが開くと、窓の左に出て、画面ごと右へ押し縮める（どちらのステージの幅も 0 にならない）。紙を押しても閉じず、閉じると分けた幅に戻る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await splitWith(page, "画面の構成")
  const stages = page.locator("[data-stage]")
  await expect(stages).toHaveCount(2)
  const before = (await stages.nth(1).boundingBox())!
  await openFromCenter(page)
  await backToBook(page)
  await expect(stages).toHaveCount(2)
  const side = (await leftSidePanel(page).boundingBox())!
  expect(side.x).toBe(0)
  expect(side.width).toBe(400)
  await expect.poll(async () => Math.round((await stages.nth(1).boundingBox())!.width)).toBeLessThan(before.width)
  const left = (await stages.nth(0).boundingBox())!
  expect(left.width).toBeGreaterThan(50)
  expect(left.x).toBeGreaterThanOrEqual(399)
  // 外（紙）を押しても閉じない
  const paper = (await page.getByRole("img", { name: "紙" }).first().boundingBox())!
  await page.mouse.click(paper.x + paper.width - 40, paper.y + 400)
  await expect(leftSidePanel(page)).toBeVisible()
  await leftSidePanel(page).getByRole("button", { name: "左サイドパネルを閉じる" }).click()
  await expect(leftSidePanel(page)).toHaveCount(0)
  await expect.poll(async () => Math.round((await stages.nth(1).boundingBox())!.width)).toBe(Math.round(before.width))
})

test("コントロールセンターは左サイドパネルに右へ押し縮められる。外を押しても閉じない", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await openFromCenter(page)
  const side = (await leftSidePanel(page).boundingBox())!
  expect(side.x).toBe(0)
  // 押し縮められると、左列の見出しが隠れて上の帯に参加者のボタンが出る。
  const center = page.locator('[data-compact-center="true"]')
  const centerBox = (await center.boundingBox())!
  expect(centerBox.x).toBeGreaterThanOrEqual(side.width - 1)
  expect(centerBox.x + centerBox.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1)
  await center.getByRole("button", { name: "参加者", exact: true }).click()
  await expect(leftSidePanel(page)).toBeVisible()
})
