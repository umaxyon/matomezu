import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { expect, test } from "@playwright/test"

const site = pathToFileURL(resolve("site/index.html")).href

test("公式サイトのトップは日英ともオフラインで接続例を表示し、実画面を拡大できる", async ({ page }) => {
  await page.context().setOffline(true)
  await page.goto(site)
  const board = page.locator(".board")
  const dialog = page.getByRole("dialog")
  for (const lang of ["ja", "en"]) {
    await expect(page.locator("html")).toHaveAttribute("lang", lang)
    await expect(page.locator(".lead")).toContainText("LAN")
    for (const name of ["Claude Code", "Codex", "Antigravity CLI"]) {
      await expect(page.locator(".lead")).toContainText(name)
      await expect(page.locator(".host li").filter({ hasText: name })).toHaveCount(2)
    }
    await expect(page.locator(".host li img")).toHaveCount(6)
    await page
      .locator(".network img")
      .evaluateAll(imgs => Promise.all(imgs.map(img => (img as HTMLImageElement).decode())))
    await board.click()
    await expect(dialog).toBeVisible()
    await expect(dialog.locator("img")).toHaveAttribute("src", new RegExp(`/${lang}-board.png$`))
    await dialog.locator("img").evaluate(img => (img as HTMLImageElement).decode())
    await dialog.getByRole("button").click()
    await expect(dialog).toBeHidden()
    await page.locator("#language").click()
  }
  await page.locator('a[href="original.html"]').click()
  await expect(page.locator("h1")).toContainText("指さして")
})

test("接続先と担当名が収まり、PC ではボードの左右、狭い画面では下に並ぶ", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(site)
  await expect(page.locator(".pulse:visible")).toHaveCount(0)
  await expect(page.locator(".flight span")).toHaveCount(2)
  await page.locator(".courier").evaluate(async el => {
    const sprite = new Image()
    sprite.src = getComputedStyle(el).backgroundImage.slice(5, -2)
    await sprite.decode()
    if (sprite.naturalWidth !== 2 * sprite.naturalHeight) throw new Error("鳥の画像は左右に1羽ずつ")
  })
  for (const width of [320, 390, 681, 960, 961, 1101, 1440, 1920]) {
    await page.setViewportSize({ width, height: width === 1440 ? 768 : 850 })
    for (const lang of ["ja", "en"]) {
      await expect(page.locator("html")).toHaveAttribute("lang", lang)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await expect(page.locator(".lead span:visible")).toHaveCount(1)
      await expect(page.locator(".lead span:visible")).toHaveAttribute("lang", lang)
      const local = (await page.locator(".local").boundingBox())!
      const remote = (await page.locator(".remote").boundingBox())!
      const board = (await page.locator(".board").boundingBox())!
      const magnifier = (await page.locator(".board svg").boundingBox())!
      const screenshot = (await page.locator(".board img").boundingBox())!
      expect(magnifier.y).toBeGreaterThan(screenshot.y + screenshot.height)
      const owl = (await page.locator(".owl").boundingBox())!
      expect(owl.y + owl.height).toBeLessThan(remote.y)
      if (width > 960) {
        expect(local.x + local.width).toBeLessThan(board.x)
        expect(board.x + board.width).toBeLessThan(remote.x)
      } else {
        expect(board.y + board.height).toBeLessThan(local.y)
        expect(local.y + local.height).toBeLessThan(remote.y)
      }
      const overflow = await page.locator(".host li").evaluateAll(nodes =>
        nodes
          .filter(node => {
            const name = node.querySelector("div")!
            const line = parseFloat(getComputedStyle(name).lineHeight)
            const frame = node.getBoundingClientRect()
            const text = name.getBoundingClientRect()
            return name.clientHeight >= 2.5 * line || text.left < frame.left || text.right > frame.right
          })
          .map(node => node.textContent),
      )
      expect(overflow, `${lang} at ${width}px`).toEqual([])
      await page.locator("#language").click()
    }
  }
})

test("トップで明暗を選べて、言語を変えても配色を保つ", async ({ page }) => {
  await page.context().setOffline(true)
  await page.goto(site)
  const root = page.locator("html")
  await expect(root).toHaveAttribute("data-theme", "light")
  const background = () => root.evaluate(el => getComputedStyle(el).backgroundColor)
  const light = await background()
  await expect(page.locator(".lead")).toHaveCSS("font-family", /Noto Sans CJK JP/)
  await page.getByRole("button", { name: "ダーク" }).click()
  await expect(root).toHaveAttribute("data-theme", "dark")
  expect(await background()).not.toBe(light)
  await page.locator("#language").click()
  await expect(page.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "Light" }).click()
  expect(await background()).toBe(light)
  await page.goto(new URL("agents/index.html?theme=dark", site).href)
  await expect(page).toHaveURL(`${site}?theme=dark`)
  await expect(page.getByRole("button", { name: "ダーク" })).toHaveAttribute("aria-pressed", "true")
})
