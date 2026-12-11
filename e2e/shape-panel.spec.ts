// シェイプパネル（base のツールボックス）: フッタメニューの「形」のボタンで形のアイコンの格子を開き、形を押してから紙を押すと、その形の追加のダイアログが開く。
// 図面のパネルにはシェイプ（@matomezu/art）が並ぶ
import { expect, type Page, test } from "./fixtures"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { newBook } from "./helpers/new-book"
import { items, paper } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

async function flowchartBook(page: Page) {
  await openFirstBook(page)
  const add = await newBook(page, "流れ", "フローチャート")
  await add.getByRole("button", { name: "作成" }).click()
  await expect(paper(page)).toBeVisible()
}

test("「形」のボタンでパネルを開き、乗せたまま形を押すとフッタメニューごと閉じ、紙を押した所でその形の追加のダイアログが開く。Escape はパネルだけを閉じる", async ({
  page,
}) => {
  await flowchartBook(page)
  const tools = page.getByRole("toolbar", { name: "ツール" })
  await pickFooterMenuTool(page, "形")
  const panel = tools.getByRole("group", { name: "形" })
  await expect(panel).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(panel).toBeHidden()
  await pickFooterMenuTool(page, "形")
  await panel.getByRole("button", { name: "ひし形" }).hover()
  await panel.getByRole("button", { name: "ひし形" }).click()
  await expect(panel).toBeHidden()
  // フッタメニューは下がって読み上げから外れるので、ボタンそのもので見る
  await expect(page.locator(`button[aria-label="形"]`)).toHaveAttribute("aria-pressed", "true")
  const p = (await paper(page).boundingBox())!
  await page.mouse.click(p.x + 200, p.y + 200)
  const add = page.getByRole("dialog", { name: "形の追加" })
  await expect(add).toBeVisible()
  await add.getByRole("button", { name: "追加" }).click()
  await expect(page.locator('[data-shape-kind="diamond"]')).toHaveCount(1)
})

test("図面のパネルのシェイプを置くと、ピクトの足元にキャプションを出し、つかめるのは枠の左右の辺とピクトの四隅", async ({
  page,
}) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "形")
  const panel = page.getByRole("toolbar", { name: "ツール" }).getByRole("group", { name: "形" })
  await panel.getByRole("button", { name: "スティックマン" }).click()
  const p = (await paper(page).boundingBox())!
  await page.mouse.click(p.x + 200, p.y + 150)
  const add = page.getByRole("dialog", { name: "絵の追加" })
  await add.getByLabel("キャプション").fill("利用者")
  await add.getByRole("button", { name: "追加" }).click()
  const item = items(page).first()
  await expect(item.locator('[data-part="figure"]').first()).toBeVisible()
  await expect(item).toContainText("利用者")
  const grips = item.locator("[data-grip]:not([data-figure])")
  await expect(grips).toHaveCount(2)
  expect(await grips.evaluateAll(gs => gs.map(g => g.getAttribute("data-grip")))).toEqual(["left", "right"])
  // ピクトの四隅はピクトの大きさを変えるつまみ
  const corners = item.locator("[data-grip][data-figure]")
  await expect(corners).toHaveCount(4)
  // 右下のピクトの角を引くと、ピクトが広がる（ピクトは真ん中なので、幅は両側へ）
  const span = async () => {
    const a = (await corners.filter({ has: page.locator("xpath=self::*[@data-grip='top-left']") }).boundingBox())!
    const b = (await item.locator('[data-grip="bottom-right"][data-figure]').boundingBox())!
    return { w: b.x - a.x, h: b.y - a.y }
  }
  const was = await span()
  const grip = (await item.locator('[data-grip="bottom-right"][data-figure]').boundingBox())!
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(grip.x + grip.width / 2 + 10, grip.y + grip.height / 2 + 20, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await span()).h).toBeGreaterThan(was.h + 10)
  expect((await span()).w).toBeGreaterThan(was.w + 10)
})

test("「形」のボタンの左にそろえて開くと窓の右からはみ出すときは、はみ出す分だけ左へずらして、パネルを窓に収めて開く", async ({
  page,
}) => {
  await page.setViewportSize({ width: 760, height: 700 })
  await openFirstBook(page)
  await pickFooterMenuTool(page, "形")
  const panel = page.getByRole("toolbar", { name: "ツール" }).getByRole("group", { name: "形" })
  await expect(panel).toBeVisible()
  const button = (await page.locator(`button[aria-label="形"]`).boundingBox())!
  const box = (await panel.boundingBox())!
  expect(button.x + box.width).toBeGreaterThan(760) // ボタンの左にそろえれば、はみ出す
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(760)
  await expect(panel.getByRole("button").last()).toBeInViewport({ ratio: 1 })
})
