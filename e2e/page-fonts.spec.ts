// ページの字の字体: 画面の言語の字の字体を先に並べ、どの言語・どの並びで描いても、字の幅は core の計算と同じ
import type { Page } from "@playwright/test"
import { expect, test } from "./fixtures"
import { openFirstBook } from "./helpers/url"
import { coreWidthOf, PAGE_FONT_SAMPLES, PAGE_FONT_SIZE, PAGE_FONT_WEIGHTS, pageFontKey } from "./text-widths"

// ページを描く所（--page-font を置いた要素）の字体の並び
const pageFontOf = (page: Page) =>
  page
    .locator('[style*="--page-font"]')
    .first()
    .evaluate(el => getComputedStyle(el).getPropertyValue("--page-font").trim())

// 測る字の CSS（箱の本文と同じ）で字を置き、字の幅を測る（字体の並びは order）。置くのは拡大縮小の外（body）。
// html の lang を lang に替えて測る（字体の言語ごとの置き換えを止めているか。null は lang を外す）
async function drawnWidths(page: Page, lang: string | null, order: string) {
  return page.evaluate(
    async ({ samples, weights, lang, order, size }) => {
      const root = document.documentElement
      const was = root.getAttribute("lang")
      if (lang === null) root.removeAttribute("lang")
      else root.setAttribute("lang", lang)
      const out: Record<string, number> = {}
      for (const weight of weights) {
        for (const text of samples) {
          const span = document.createElement("span")
          span.textContent = text
          span.style.cssText = [
            `font-family: ${order}`,
            "font-feature-settings: var(--page-font-features)",
            `font-size: ${size}px; font-weight: ${weight}; line-height: 1; white-space: pre`,
            "letter-spacing: 0; font-kerning: none; font-variant-ligatures: none",
            "text-spacing-trim: space-all; text-autospace: no-autospace",
            "position: absolute; left: 0; top: 0",
          ].join(";")
          document.body.append(span)
          await document.fonts.load(`${weight} ${size}px ${order}`, text)
          await document.fonts.ready
          const range = document.createRange()
          range.selectNodeContents(span)
          out[`${weight}:${text}`] = range.getBoundingClientRect().width
          span.remove()
        }
      }
      if (was === null) root.removeAttribute("lang")
      else root.setAttribute("lang", was)
      return out
    },
    { samples: [...PAGE_FONT_SAMPLES], weights: [...PAGE_FONT_WEIGHTS], lang, order, size: PAGE_FONT_SIZE },
  )
}

const ORDERS = [
  '"Noto Sans JP", "Noto Sans KR", "Noto Sans SC", "Noto Sans TC", sans-serif',
  '"Noto Sans KR", "Noto Sans JP", "Noto Sans SC", "Noto Sans TC", sans-serif',
  '"Noto Sans SC", "Noto Sans JP", "Noto Sans KR", "Noto Sans TC", sans-serif',
  '"Noto Sans TC", "Noto Sans JP", "Noto Sans KR", "Noto Sans SC", sans-serif',
]

for (const [locale, first] of [
  ["ja-JP", "Noto Sans JP"],
  ["ko-KR", "Noto Sans KR"],
  ["zh-CN", "Noto Sans SC"],
  ["zh-TW", "Noto Sans TC"],
  ["en-US", "Noto Sans JP"],
] as const) {
  test.describe(`ブラウザの言語が ${locale} のとき`, () => {
    test.use({ locale })
    test(`ページの字の字体の並びの頭は ${first} で、その字体を読む`, async ({ page }) => {
      await openFirstBook(page)
      await expect.poll(() => pageFontOf(page)).toMatch(new RegExp(`^"${first}"`))
      const order = await pageFontOf(page)
      await page.evaluate(order => document.fonts.load(`13px ${order}`, "한这這あa"), order)
      const loaded = await page.evaluate(() =>
        [...document.fonts].filter(f => f.status === "loaded").map(f => f.family),
      )
      expect(loaded.map(f => f.replace(/["']/g, ""))).toContain(first)
    })
  })
}

test("どの言語の html でも、どの字体の並びでも、ページの字の幅は core の計算と同じ", async ({ page }) => {
  await openFirstBook(page)
  await expect.poll(() => pageFontOf(page)).not.toBe("")
  for (const lang of ["ja", "ko", "zh-Hans", "zh-Hant", "en", null]) {
    for (const order of ORDERS) {
      const drawn = await drawnWidths(page, lang, order)
      for (const weight of PAGE_FONT_WEIGHTS) {
        for (const text of PAGE_FONT_SAMPLES) {
          const core = coreWidthOf(pageFontKey(weight, text))
          expect(core, text).toBeDefined()
          const width = drawn[pageFontKey(weight, text)] ?? 0
          expect(Math.abs(width - core!), `${lang} ${order} ${weight} ${text}: ${width} / ${core}`).toBeLessThan(0.5)
        }
      }
    }
  }
})
