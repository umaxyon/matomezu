// 実行ログ: 設定で入れるとコントロールセンターに画面が出て、AI の断られた呼び出しが理由と引数と一緒に見え、切ると画面ごと消える
import { expect, test } from "./fixtures"
import { aiPerform, joinParticipant } from "./helpers/ai"
import { openSettings, settingsDialog } from "./helpers/settings"
import { CONTROL_CENTER_URL } from "./helpers/url"

test("実行ログは、入れている間だけコントロールセンターに出て、断られた呼び出しの訳を見せる", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const who = await joinParticipant(page, "sub_a")
  const tile = page.getByRole("button", { name: "実行ログ", exact: true })
  const toggle = async () => {
    await openSettings(page)
    await settingsDialog(page).getByRole("tab", { name: "プラグイン" }).click()
    await settingsDialog(page).getByRole("switch", { name: "実行ログ" }).click()
    await page.keyboard.press("Escape")
    await expect(settingsDialog(page)).toBeHidden()
  }
  await expect(page.getByRole("button", { name: "郵便箱", exact: true }).first()).toBeVisible()
  await expect(tile).toHaveCount(0)
  await toggle()
  await tile.click()
  await expect(tile).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByText("呼び出しはありません")).toBeVisible()

  const headers = { ...who.headers, "X-Matomezu-Tool": "perform" }
  await aiPerform(page, { action: "@matomezu/base:book-create", args: { title: "本" } }, headers)
  await aiPerform(page, { action: "@matomezu/base:book-create", args: { titel: "まちがい" } }, headers)
  const rows = page.locator("tbody tr").filter({ hasText: "sub_a" })
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText("断り") // 新しい物が上
  await expect(rows.last()).toContainText("成功")
  await page.getByLabel("失敗だけ").check()
  await expect(rows).toHaveCount(1)
  await rows.first().click()
  await expect(page.locator("pre")).toContainText("まちがい")
  await page.getByLabel("失敗だけ").uncheck()
  await page.getByLabel("プラグイン", { exact: true }).selectOption("@matomezu/base")
  await expect(rows).toHaveCount(2)
  await page.getByRole("tab", { name: /^warning \d+$/ }).click()
  await expect(page.locator("tbody tr").filter({ hasText: "sub_a" })).toHaveCount(0)
  await page.getByRole("tab", { name: "AI の呼び出し" }).click()
  await page.getByRole("button", { name: "消す", exact: true }).click()
  await expect(page.getByText("呼び出しはありません")).toBeVisible()

  // 出したまま切ると、ボタンも画面も消えてプロジェクトの画面に戻る
  await toggle()
  await expect(tile).toHaveCount(0)
  await expect(page.getByRole("tab", { name: "AI の呼び出し" })).toHaveCount(0)
  await expect(page.locator('button[aria-label="プロジェクト"]')).toHaveAttribute("aria-pressed", "true")
})
