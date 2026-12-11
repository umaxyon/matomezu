import { expect, joinedAiAuth, test } from "./fixtures"
import { onPaper } from "./helpers/paper"
import { picker, pickTool, toolNow } from "./helpers/tool-picker"
import { openFirstBook } from "./helpers/url"

test("ダイアログの上で右ボタンを長押しすると、道具だけの右プレスメニューがダイアログの上に出て、鳥を選ぶと開いた所の道具が鳥になり、ダイアログは開いたまま", async ({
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
  await page.mouse.move(head.x + head.width + 40, head.y + head.height / 2)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(picker(page).locator("[data-menu-command]")).toHaveCount(0) // 右プレスボタンは並べない
  await expect(picker(page).locator("[data-minimap]")).toHaveCount(0)
  await pickTool(page, "鳥ツール")
  await expect(picker(page)).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await expect(picker(page).getByRole("button", { name: "鳥ツール" })).toHaveAttribute("aria-pressed", "true")
  // 鳥のレイヤーがダイアログの枠で受ける（枠に鳥のポインタが出る）
  await expect.poll(() => dialog.locator("[data-dialog-body]").evaluate(el => el.className)).toMatch(/held/)
  await page.keyboard.press("Escape")
  await expect(picker(page)).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await page.mouse.click(5, 5) // 外を押して閉じる
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => toolNow(page)).toContain("bird")
})
