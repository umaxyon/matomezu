// 「？」のボタン（HelpButton）の吹き出しの置き場所
import { expect, test } from "./fixtures"
import { openGeneral, settingsDialog } from "./helpers/settings"

test("translate のあるダイアログの中でも、「？」の吹き出しはボタンの下に左をそろえて出る", async ({ page }) => {
  await page.goto("/")
  await openGeneral(page)
  const dialog = settingsDialog(page)
  // translate のあるダイアログ（窓に固定して置く物は、そのダイアログを基準に置かれる）
  await dialog.evaluate(d => {
    ;(d as HTMLElement).style.translate = "60px 30px"
  })
  await dialog.getByRole("tab", { name: "ワークルーム", exact: true }).click()
  const button = dialog.getByRole("button", { name: "コンテキストバー上限" })
  await button.click()
  const note = dialog.getByRole("note")
  await expect(note).toBeVisible()
  const b = (await button.boundingBox())!
  const n = (await note.boundingBox())!
  expect(n.x).toBeCloseTo(b.x, 0)
  expect(n.y).toBeGreaterThanOrEqual(b.y + b.height)
  expect(n.y).toBeLessThan(b.y + b.height + 20)
})
