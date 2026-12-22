import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { expect, test } from "@playwright/test"

const site = pathToFileURL(resolve("site/original.html")).href

test("公式サイトをオフラインで開き、日英の本文と画面例を切り替える", async ({ page }) => {
  await page.context().setOffline(true)
  await page.goto(site)
  await expect(page.locator("h1")).toContainText("指さして")
  for (const width of [1440, 901, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    for (const lang of ["ja", "en"]) {
      await expect(page.locator("html")).toHaveAttribute("lang", lang)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await page.evaluate(async () => {
        await Promise.all(
          Array.from(document.images, img => {
            if (!img.src) return Promise.resolve()
            img.loading = "eager"
            return img.decode()
          }),
        )
      })
      for (const img of await page.locator("[data-shot]").all()) {
        await expect(img).toHaveAttribute("src", new RegExp(`^images/${lang}`))
      }
      await page.locator("#language").click()
    }
  }
  await page.locator("#team .shot").click()
  await expect(page.locator("dialog")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.locator("dialog")).toBeHidden()
  for (const link of await page.locator(".cta").all()) {
    await expect(link).toHaveAttribute("href", "https://github.com/umaxyon/matomezu")
  }
})

test("鳥が飛び、各説明と画面例は一緒にスクロールする。動き軽減時は鳥も止まる", async ({ page }) => {
  await page.goto(site)
  const bird = page.locator(".sky img")
  const start = await bird.evaluate(img => img.style.left)
  await page.mouse.wheel(0, 250)
  await expect.poll(() => bird.evaluate(img => img.style.left)).not.toBe(start)
  for (const width of [1440, 901, 390]) {
    await page.setViewportSize({ width, height: 850 })
    for (const lang of ["ja", "en"]) {
      await expect(page.locator("html")).toHaveAttribute("lang", lang)
      const images = []
      for (const [i, shot] of ["-draw", "6-note", "7-ask"].entries()) {
        const row = page.locator("article").nth(i)
        const image = row.locator(".shot img")
        await expect(image).toHaveAttribute("data-shot", shot)
        await row.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }))
        await image.evaluate(img => (img as HTMLImageElement).decode())
        const label = (await row.locator(":scope > div").boundingBox())!
        const before = (await image.boundingBox())!
        if (width > 900 && !i) expect(before.x).toBeGreaterThan(label.x + label.width)
        else expect(before.y).toBeGreaterThan(label.y + label.height)
        await page.evaluate(() => window.scrollBy({ top: 120, behavior: "instant" }))
        const after = (await image.boundingBox())!
        expect(before.y - after.y).toBeCloseTo(120, 0)
        images.push(after.y + (await page.evaluate(() => scrollY)))
      }
      if (width > 900) expect(images[2]).toBeCloseTo(images[1]!, 0)
      else expect(images[2]).toBeGreaterThan(images[1]!)
      await page.locator("#language").click()
    }
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  await expect(page.locator("article .shot:visible")).toHaveCount(3)
  await expect.poll(() => bird.evaluate(img => img.style.left)).toBe(start)
})

test("連携図の右下と6点の画面例を確認し、日英の各作例を拡大できる", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(site)
  const connection = page.locator("#about img")
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 850 })
    await connection.scrollIntoViewIfNeeded()
    expect(
      await connection.evaluate(img => {
        const style = getComputedStyle(img)
        const radius = style.borderBottomRightRadius.split(" ").map(parseFloat)
        return (
          parseFloat(style.paddingRight) >= (img.clientWidth * radius[0]!) / 100 ||
          parseFloat(style.paddingBottom) >= (img.clientHeight * (radius[1] ?? radius[0]!)) / 100
        )
      }),
    ).toBe(true)
  }
  const first = page.locator("[data-example]").first()
  await expect(first).toHaveAttribute("data-example", "draw")
  await expect(first).toHaveAttribute("aria-pressed", "true")
  await expect(page.locator("[data-example]")).toHaveCount(6)
  for (const lang of ["ja", "en"]) {
    for (const name of ["draw", "mind", "flow", "dir", "chart", "slide"]) {
      const choice = page.locator(`[data-example="${name}"]`)
      await choice.click()
      await expect(choice).toHaveAttribute("aria-pressed", "true")
      await expect(page.locator('[data-example][aria-pressed="true"]')).toHaveCount(1)
      const img = page.locator("article .shot img").first()
      await expect(img).toHaveAttribute("src", `images/${lang}-${name}.png`)
      await img.click()
      const preview = page.locator("dialog img")
      await expect(preview).toHaveAttribute("src", new RegExp(`/${lang}-${name}\\.png$`))
      await preview.evaluate(img => (img as HTMLImageElement).decode())
      await page.locator("dialog button").click()
    }
    await page.locator("#language").click()
  }
})
