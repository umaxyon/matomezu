// 試しの常駐の画面を、利用者として（画面 cookie を持って）開く
import { type Browser, chromium, type Page } from "playwright"
import type { Resident } from "../../drawing/tool/programs"

export async function openScreen({ url, cookie }: Resident): Promise<{ browser: Browser; page: Page }> {
  const browser = await chromium.launch()
  const page = await browser.newPage({ locale: "ja-JP", reducedMotion: "reduce" })
  page.setDefaultTimeout(10000)
  const i = cookie.indexOf("=")
  await page.context().addCookies([{ name: cookie.slice(0, i), value: cookie.slice(i + 1), url }])
  await page.goto(url)
  return { browser, page }
}
