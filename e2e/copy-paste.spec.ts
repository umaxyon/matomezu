// 図面のコピー・貼り付け: 選んだ箱を Ctrl+C で写して Ctrl+V で貼ると、同じ箱が増えて貼った箱が選ばれる（何も選んでいなければポインタの所に貼る）。Ctrl+Z で 1 段戻る。右クリックのメニューにも出る。
// 写しは OS のクリップボードにも書くので、別のタブの Ctrl+V でも貼れる
import { expect, test } from "./fixtures"
import { addBox, items, onPaper } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

test("箱を選んで Ctrl+C・Ctrl+V で貼ると箱が増えて貼った箱が選ばれ、Ctrl+Z で 1 段戻る。Ctrl+D は選んだ箱を複製する", async ({
  page,
}) => {
  await openFirstBook(page)
  await addBox(page, 100, 150)
  await expect(items(page)).toHaveCount(1)
  const box = (await items(page).first().boundingBox())!
  // 置いた箱は選んだまま（選んだ箱を押すと、中のブロックを選ぶ）
  await expect(items(page).first()).toHaveAttribute("data-selected", "true")
  await page.keyboard.press("ControlOrMeta+c")
  await page.keyboard.press("ControlOrMeta+v")
  await expect(items(page)).toHaveCount(2)
  await expect(page.locator('[data-item][data-selected="true"]')).toHaveCount(1)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(items(page)).toHaveCount(1)
  const empty = await onPaper(page, 700, 500)
  await page.mouse.click(empty.x, empty.y)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(items(page).first()).toHaveAttribute("data-selected", "true")
  await page.keyboard.press("ControlOrMeta+d")
  await expect(items(page)).toHaveCount(2)
})

test("箱を右クリックしたメニューから切り取って、紙を右クリックしたメニューから貼る", async ({ page }) => {
  await openFirstBook(page)
  await addBox(page, 100, 150)
  const box = (await items(page).first().boundingBox())!
  await items(page).first().click({ button: "right" })
  await page.getByRole("menuitem", { name: "切り取り" }).click()
  await expect(items(page)).toHaveCount(0)
  await page.mouse.click(box.x + 400, box.y + 200, { button: "right" })
  await page.getByRole("menuitem", { name: "貼り付け" }).click()
  await expect(items(page)).toHaveCount(1)
})

test("メニューから写した箱を、別のタブで Ctrl+V で貼る", async ({ page, context }) => {
  await openFirstBook(page)
  await addBox(page, 100, 150)
  await items(page).first().click({ button: "right" })
  await page.getByRole("menuitem", { name: "コピー" }).click()
  const other = await context.newPage()
  await openFirstBook(other)
  await expect(items(other)).toHaveCount(1)
  const box = (await items(other).first().boundingBox())!
  await other.mouse.click(box.x + 400, box.y + 200)
  await other.keyboard.press("ControlOrMeta+v")
  await expect(items(other)).toHaveCount(2)
})

test("箱を Ctrl+X で切り取って、Ctrl+V で貼る", async ({ page }) => {
  await openFirstBook(page)
  await addBox(page, 100, 150) // 置いた箱は選んだまま
  await page.keyboard.press("ControlOrMeta+x")
  await expect(items(page)).toHaveCount(0)
  await page.keyboard.press("ControlOrMeta+v")
  await expect(items(page)).toHaveCount(1)
})

test("何も選ばずに Ctrl+V で貼ると、左上でなくポインタの所に貼る", async ({ page }) => {
  await openFirstBook(page)
  await addBox(page, 100, 150) // 置いた箱は選んだまま
  await page.keyboard.press("ControlOrMeta+c")
  const empty = await onPaper(page, 500, 400)
  await page.mouse.click(empty.x, empty.y) // 何も無い所を押して選択を外す
  await expect(page.locator('[data-item][data-selected="true"]')).toHaveCount(0)
  await page.keyboard.press("ControlOrMeta+v")
  await expect(items(page)).toHaveCount(2)
  const pasted = (await page.locator('[data-item][data-selected="true"]').boundingBox())!
  // 貼った箱の左上が、ポインタの所に来る
  expect(Math.abs(pasted.x - empty.x)).toBeLessThan(4)
  expect(Math.abs(pasted.y - empty.y)).toBeLessThan(4)
})
