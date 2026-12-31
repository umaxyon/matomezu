import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { expect, test } from "@playwright/test"

test("対応環境の鳥はお腹の右下まで体の色の縁が続く", async ({ page }) => {
  await page.context().setOffline(true)
  await page.goto(pathToFileURL(resolve("site/environments.html")).href)
  const bird = page.locator('img[src="images/bird.svg"]')
  await expect(bird).toHaveJSProperty("width", 46)
  // file: の画像を直接描くと画素を読めないため、同じ絵をデータ URL で読む
  const svg = readFileSync(new URL(await bird.evaluate(image => (image as HTMLImageElement).src)), "base64")
  const widths = await page.evaluate(async data => {
    const image = new Image()
    image.src = `data:image/svg+xml;base64,${data}`
    await image.decode()
    const canvas = document.createElement("canvas")
    const scale = 4
    canvas.width = 112 * scale
    canvas.height = 86 * scale
    const ctx = canvas.getContext("2d")!
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return [76, 82, 88].map(x => {
      const column = ctx.getImageData(x * scale, 55 * scale, 1, 25 * scale).data
      let count = 0
      for (let i = 0; i < column.length; i += 4) {
        if (column[i + 1]! < 128 && column[i + 3]! >= 128) count++
      }
      return count / scale
    })
  }, svg)
  // 幅 46 px で少なくとも 1 px 分の縁を残す
  expect((Math.min(...widths) * 46) / 112).toBeGreaterThanOrEqual(1)
})
