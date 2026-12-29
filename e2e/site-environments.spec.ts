import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { expect, test } from "@playwright/test"

const site = pathToFileURL(resolve("site/environments.html")).href

test("対応環境はオフラインで日英を切り替えても製品、アイコン、参加の印が一致する", async ({ page }) => {
  await page.context().setOffline(true)
  await page.goto(site)
  const rows = page.locator("tbody tr")
  await expect(rows.locator("th")).toHaveText([
    "Claude Code",
    "Codex",
    "Antigravity",
    "Grok Build",
    "Muse Code",
    "OpenCode",
  ])
  await expect(rows.locator("img")).toHaveCount(6)
  await page.evaluate(() => Promise.all(Array.from(document.images, image => image.decode())))
  for (const [lang, desktop, terminal] of [
    ["ja", "デスクトップ", "ターミナル"],
    ["en", "Desktop", "Terminal"],
  ] as const) {
    await expect(page.locator("html")).toHaveAttribute("lang", lang)
    await expect(page.locator("th[scope=colgroup]")).toHaveText([desktop, terminal], { useInnerText: true })
    await expect(rows.nth(0).locator("td")).toHaveText(["✓", "✓", "✓", "✓", "✓", "✓"])
    await expect(rows.nth(1).locator("td")).toHaveText(["✓", "✓", "✓", "✓", "✓", "✓"])
    await expect(rows.nth(2).locator("td")).toHaveText(["✓", "✓", "✓", "✓", "✓", "✓"])
    await expect(rows.nth(3).locator("td")).toHaveText(["✓", "✓", "✓", "✓", "✓", "✓"])
    await expect(rows.nth(4).locator("td")).toHaveText(["", "", "", "", "", "✓"])
    await expect(rows.nth(5).locator("td")).toHaveText(["✓", "✓", "✓", "✓", "✓", "✓"])
    const systems = ["macOS", "Windows", "Linux (WSL)"]
    await expect(page.locator("thead tr:last-child th")).toHaveText([...systems, ...systems], { useInnerText: true })
    for (const width of [320, 375, 768, 1280]) {
      await page.setViewportSize({ width, height: 720 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      expect(
        await page.locator("th").evaluateAll(cells => cells.every(cell => cell.scrollWidth <= cell.clientWidth)),
      ).toBe(true)
      if (width === 1280) expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(720)
    }
    await page.getByRole("button").click()
  }
  await expect(page.getByRole("heading")).toHaveText("対応環境", { useInnerText: true })
})
