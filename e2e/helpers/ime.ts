// 日本語の変換中（確定前の字）を、ブラウザの入力の口（CDP の Input.imeSetComposition）で作る
import type { Page } from "@playwright/test"

// caret は変換中の字の中のカーソルの位置（省くと字の終わり。文節を選んでいる間は途中や頭に来る）
export async function imeCompose(page: Page, text: string, caret = text.length) {
  const session = await page.context().newCDPSession(page)
  await session.send("Input.imeSetComposition", { text, selectionStart: caret, selectionEnd: caret })
  await session.detach()
}
