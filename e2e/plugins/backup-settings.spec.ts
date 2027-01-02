// 設定画面の「データベース」: 保存が遅れている間に閉じて開き直し、別の項目を変えても、前の変更が残る。残す数を保存できなければ、保存されている数に戻る
import { expect, test } from "../fixtures"
import { openSettings, settingsDialog } from "../helpers/settings"

const SETTINGS = "**/api/backup/settings"

// 前のテストが保存した設定が残れば分かるよう、同じ常駐で続けて確かめる
test.describe.configure({ mode: "default" })

for (const held of ["頼み", "答え"] as const) {
  test(`保存の${held}が遅れている間に開き直して別の項目を変えても、前の変更は残る`, async ({ page }) => {
    await page.goto("/")
    const dialog = settingsDialog(page)
    const keep = dialog.getByRole("spinbutton", { name: "残す数" })
    const daily = dialog.getByRole("switch", { name: "バックアップを取る" })
    const open = async () => {
      await openSettings(page)
      await dialog.getByRole("tab", { name: "データベース" }).click()
    }
    await open()
    await expect(keep).toHaveValue("7")
    await expect(daily).toBeChecked()

    const gate = Promise.withResolvers<void>()
    const reached = Promise.withResolvers<void>()
    await page.route(SETTINGS, async route => {
      const response = held === "答え" ? await route.fetch() : undefined
      reached.resolve()
      await gate.promise
      await (response ? route.fulfill({ response }) : route.continue())
    })
    await keep.fill("3")
    await keep.press("Enter")
    await reached.promise
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await open()
    gate.resolve()
    await expect(keep).toHaveValue("3")
    await daily.click()
    await expect(daily).not.toBeChecked()

    await page.reload()
    await open()
    await expect(keep).toHaveValue("3")
    await expect(daily).not.toBeChecked()
  })
}

test("残す数を保存できなければ、わけを出し、保存されている数に戻す", async ({ page }) => {
  await page.goto("/")
  await openSettings(page)
  const dialog = settingsDialog(page)
  await dialog.getByRole("tab", { name: "データベース" }).click()
  const keep = dialog.getByRole("spinbutton", { name: "残す数" })
  await expect(keep).toHaveValue("7")
  await page.route(SETTINGS, route => route.fulfill({ status: 500 }))
  await keep.fill("13")
  await keep.press("Enter")
  await expect(dialog.getByRole("alert")).toHaveText("設定を変えられませんでした")
  await expect(keep).toHaveValue("7")
})
