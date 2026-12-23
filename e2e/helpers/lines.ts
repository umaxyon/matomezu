// 字が何行で描かれているか（折り返せば 2 以上）
import type { Locator } from "@playwright/test"

export const linesOf = (l: Locator) =>
  l.evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return new Set([...range.getClientRects()].filter(r => r.width > 1).map(r => Math.round(r.bottom))).size
  })
