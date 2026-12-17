// 左右に分けたステージの片方が隠れている間（「□」で広げた・右サイドパネルを開いた）に、隠れた側のブックを書庫から開くか AI が開くと、左右が見える形に戻す
import { drawingPage, testBook } from "../test/lineup"
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { allowAiShow } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { rightSidePanel } from "./helpers/side-panel"
import { pickFromMenu } from "./helpers/stage-menu"
import { stagesUrl } from "./helpers/url"

test.use({
  viewport: { width: 1280, height: 1000 },
  books: [
    [
      testBook("b1", "図面", [drawingPage("p1", { title: "ページ 1" })]),
      testBook("b2", "帳面", [drawingPage("q1", { title: "紙 1" })]),
    ],
    {},
  ],
})

const divider = (page: Page) => page.locator("[data-divider]")
const openFromLibrary = async (page: Page, name: string) => {
  await page.getByRole("button", { name: "コントロールセンター", exact: true }).first().click()
  await openLibraryScreen(page)
  await page.getByRole("navigation", { name: "フォルダ" }).getByRole("button", { name, exact: true }).click()
  await page.getByRole("menuitem", { name: "開く", exact: true }).click()
}

test("広げている間に隠れた側のブックを書庫から開くと、左右が見える形に戻し、元のステージを押してもまた広げない", async ({
  page,
}) => {
  await page.goto(stagesUrl([{ book: "b1" }, { book: "b2" }]))
  await expect(divider(page)).toHaveCount(1)
  await page.getByRole("button", { name: "ステージを広げる" }).first().click()
  await expect(divider(page)).toHaveCount(0)
  await openFromLibrary(page, "帳面")
  await expect(divider(page)).toHaveCount(1)
  await expect(page.getByRole("tab", { name: "紙 1" })).toBeVisible()
  await page.getByRole("tab", { name: "ページ 1" }).click()
  await expect(divider(page)).toHaveCount(1)
})

test("片方が印刷プレビューの間に AI が隣のブックを開くと、右サイドパネルと印刷プレビューを閉じて、左右が見える形に戻す", async ({
  page,
}) => {
  const ai = await joinedAiAuth()
  await allowAiShow(page)
  await page.goto(stagesUrl([{ book: "b1" }, { book: "b2" }]))
  await expect(divider(page)).toHaveCount(1)
  await pickFromMenu(page, "印刷プレビュー")
  await expect(rightSidePanel(page)).toBeVisible()
  await expect(divider(page)).toHaveCount(0)
  await page.request.post("/api/ai/show", { headers: ai, data: { book: "b2" } })
  await expect(rightSidePanel(page)).toHaveCount(0)
  await expect(divider(page)).toHaveCount(1)
  await expect(page.getByRole("tab", { name: "紙 1" })).toBeVisible()
  await expect(page.locator("[data-current=true]").getByRole("tab", { name: "紙 1" })).toBeVisible()
})
