// アバター: 全体設定の頭の行の［変える］のダイアログで、画像を選んで丸で切り抜き、ユーザー名と一緒に決定すると、頭の行とコントロールセンターの左上に丸い絵が出る。
// 画像は書庫に出ない（画像のページを作らない）
import { expect, test } from "./fixtures"
import { dropFiles } from "./helpers/files"
import { openLibraryScreen } from "./helpers/library"
import { openGeneral, settingsDialog } from "./helpers/settings"

const SVG = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="teal"/></svg>`,
)

test("画像を選んで切り抜き、確定するとアバターになり、書庫には出ない", async ({ page }) => {
  await page.goto("/")
  const general = await openGeneral(page)
  const face = general.getByRole("button", { name: "アバター" })
  await expect(face.locator("img")).toHaveCount(0)
  await general.getByRole("button", { name: "変える" }).click()
  const dialog = page.getByRole("dialog", { name: "ユーザー名とアバター" })
  const picked = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "ここに画像をドロップ" }).click()
  await (await picked).setFiles([{ name: "顔.svg", mimeType: "image/svg+xml", buffer: SVG }])

  // 丸の中をドラッグすると動く（動く量の計算は avatar-crop.test.ts）
  const crop = dialog.getByRole("application", { name: "アバター" })
  await expect(crop).toBeVisible()
  const circle = crop.locator("circle")
  const before = Number(await circle.getAttribute("cx"))
  const box = (await crop.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2, { steps: 4 })
  await page.mouse.up()
  expect(Number(await circle.getAttribute("cx"))).toBe(before + 30)

  await dialog.getByLabel("ユーザー名").fill("alice")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  await expect(face.locator("img")).toHaveCount(1)
  await expect(general.getByRole("button", { name: "alice" })).toBeVisible()
  const loaded = await face.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)
  expect(loaded).toBe(256)

  // コントロールセンターの左上も同じ絵
  await settingsDialog(page).getByRole("button", { name: "閉じる" }).click()
  await expect(page.locator("img[src^='api/assets/']")).toHaveCount(1)

  // 書庫の「画像」には何も無い
  await openLibraryScreen(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  await home.getByRole("button", { name: "画像", exact: true }).dblclick()
  await expect(page.getByRole("list", { name: "画像 の中身" }).getByRole("button")).toHaveCount(0)
})

test("画像を枠に落としても入り、丸で切り抜く所を出す（枠の外の窓に落とす物としては止めない）", async ({ page }) => {
  await page.goto("/")
  const general = await openGeneral(page)
  await general.getByRole("button", { name: "変える" }).click()
  const dialog = page.getByRole("dialog", { name: "ユーザー名とアバター" })
  const zone = dialog.getByRole("button", { name: "ここに画像をドロップ" })
  const box = (await zone.boundingBox())!
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  expect(await dropFiles(page, zone, at, [{ name: "顔.svg", type: "image/svg+xml", bytes: SVG }])).toBe(true)
  await expect(dialog.getByRole("application", { name: "アバター" })).toBeVisible()
})
