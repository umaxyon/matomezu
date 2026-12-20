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

test("「？」の吹き出しは、ボタンがスクロールで隠れたら閉じ、少しのスクロールでは閉じない", async ({ page }) => {
  await page.goto("/")
  await openGeneral(page)
  const dialog = settingsDialog(page)
  await dialog.getByRole("tab", { name: "ワークルーム", exact: true }).click()
  const button = dialog.getByRole("button", { name: "コンテキストバー上限" })
  // ボタンのスクロールする祖先を低くして、ボタンが上の縁の少し下に来る所から、少し・下の端までスクロールする（窓の大きさに依らず隠れるように）
  const scroll = (to: "button" | "little" | "end") =>
    button.evaluate((b, to) => {
      let el = b.parentElement
      while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement
      if (!el) throw new Error("スクロールする祖先が無い")
      el.style.maxHeight = "60px"
      if (to === "button") el.scrollTop += b.getBoundingClientRect().top - el.getBoundingClientRect().top - 20
      else el.scrollTop = to === "little" ? el.scrollTop + 5 : el.scrollHeight
    }, to)
  await scroll("button")
  await button.click()
  const note = dialog.getByRole("note")
  await expect(note).toBeVisible()
  await scroll("little")
  await expect(note).toBeVisible()
  await scroll("end")
  await expect(button).not.toBeInViewport()
  await expect(note).toHaveCount(0)
})
