// 字の位置: 枠の中の字の、画面の上の端の位置（字を選ぶドラッグの始まりと終わりに使う）
import type { Locator } from "@playwright/test"

// area の中の字 word の、左端の少し内と右端の少し内（字の高さの真ん中）。字を選ぶドラッグの始まりと終わりに使う
export async function wordEnds(
  area: Locator,
  word: string,
): Promise<{ from: { x: number; y: number }; to: { x: number; y: number } }> {
  return area.evaluate((pane, word) => {
    const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = (n as Text).data.indexOf(word)
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(n, at)
      range.setEnd(n, at + word.length)
      const r = range.getBoundingClientRect()
      return { from: { x: r.left + 1, y: r.top + r.height / 2 }, to: { x: r.right - 1, y: r.top + r.height / 2 } }
    }
    throw new Error(`no ${word}`)
  }, word)
}
