import { expect, type Page, test } from "./fixtures"
import { addBox } from "./helpers/paper"
import { rightSidePanel } from "./helpers/side-panel"
import { splitWith } from "./helpers/split"
import { pickFromMenu } from "./helpers/stage-menu"
import { openFirstBook } from "./helpers/url"

// 隠した列も数えるので、役割ではなく名前で探す
const stages = (page: Page) => page.locator('[aria-label="ステージ"]')

const widths = async (page: Page) => {
  const boxes = await stages(page).evaluateAll(els => els.map(e => e.parentElement!.getBoundingClientRect().width))
  return boxes.map(Math.round)
}

// i 番目のステージで印刷プレビューを開き、右サイドパネルに中身が出るまで待つ
async function openPreview(page: Page, i = 0) {
  await pickFromMenu(page, "印刷プレビュー", i)
  await expect(rightSidePanel(page)).toContainText("印刷プレビュー")
}

test("印刷プレビューを開くと、窓の右から中身の幅（280px）の右サイドパネルが出て、分けていればそのステージを窓いっぱいに広げ、もう片方の幅は 0。Esc か閉じるボタンで閉じると、分けた幅に戻る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  await splitWith(page, "画面の構成")
  const split = await widths(page)
  expect(split[1]).toBeGreaterThan(100)
  await openPreview(page)
  expect(Math.round((await rightSidePanel(page).boundingBox())!.width)).toBe(280)
  const viewport = page.viewportSize()!
  expect(Math.round((await rightSidePanel(page).boundingBox())!.x + 280)).toBe(viewport.width)
  const opened = await widths(page)
  expect(opened[1]).toBe(0)
  expect(opened[0]).toBeGreaterThan(split[0]!)
  await page.keyboard.press("Escape")
  await expect(rightSidePanel(page)).toHaveCount(0)
  expect(await widths(page)).toEqual(split)
  await openPreview(page)
  await rightSidePanel(page).getByRole("button", { name: "右サイドパネルを閉じる" }).click()
  await expect(rightSidePanel(page)).toHaveCount(0)
  expect(await widths(page)).toEqual(split)
})

test("窓が右サイドパネルの幅より狭ければ、右サイドパネルが窓の幅でステージを覆う。閉じれば戻る", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  await page.setViewportSize({ width: 260, height: 700 })
  // 狭い窓ではフッタメニューが窓の外に出るので、キーで開く
  await page.keyboard.press("ControlOrMeta+p")
  await expect(rightSidePanel(page)).toContainText("印刷プレビュー")
  expect(Math.round((await rightSidePanel(page).boundingBox())!.width)).toBe(260)
  expect(await widths(page)).toEqual([0])
  // 文字の選択肢は、1 行に入り切らなければ次の行へ送り、切れない
  await page.setViewportSize({ width: 190, height: 700 })
  const order = rightSidePanel(page).getByRole("group", { name: "区画を数える順" }).last()
  const last = order.getByText("縦に進むのが先")
  const edge = (await order.boundingBox())!
  const text = (await last.boundingBox())!
  expect(text.x + text.width).toBeLessThanOrEqual(edge.x + edge.width)
  expect(text.y).toBeGreaterThan((await order.getByText("横に進むのが先").boundingBox())!.y)
  await page.setViewportSize({ width: 260, height: 700 })
  await page.keyboard.press("Escape")
  await expect(rightSidePanel(page)).toHaveCount(0)
  expect(await widths(page)).toEqual([260])
})
