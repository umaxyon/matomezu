// ミニゲームパック（同梱）: 設定画面から入れて有効にし、コントロールセンターの［ゲームパック］からクロンダイクを始めると、台の上が押せる
import { expect, test } from "./fixtures"
import { untilReloaded } from "./helpers/reload"
import { enablePlugins, openSettings, settingsDialog } from "./helpers/settings"
import { controlCenterScreen, openFirstBook, placeUrl } from "./helpers/url"

test("クロンダイクを始めると、山札を押してめくれる", async ({ page }) => {
  await openFirstBook(page)
  await openSettings(page)
  const dialog = settingsDialog(page)
  await dialog.getByRole("tab", { name: "プラグイン" }).click()
  const panel = dialog.getByRole("tabpanel", { name: "プラグイン" })
  await panel.getByRole("button", { name: "インストール…", exact: true }).click()
  const ask = page.getByRole("dialog").filter({ hasText: "「ミニゲームパック" })
  await untilReloaded(page, () => ask.getByRole("button", { name: "インストール", exact: true }).click())
  await enablePlugins(page, "ミニゲームパック")

  await page.goto(placeUrl([controlCenterScreen]))
  await page.getByRole("button", { name: "ゲームパック", exact: true }).click()
  await page.getByRole("button", { name: /クロンダイク/ }).click()
  await page.getByRole("button", { name: "始める", exact: true }).first().click()
  await expect(page.getByText("手数 0")).toBeVisible()
  await page.getByRole("button", { name: "山札をめくる" }).click()
  await expect(page.getByText("手数 1")).toBeVisible()
})
