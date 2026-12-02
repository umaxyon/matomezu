// HTML のページの印刷: 文書を紙の幅で描いて、紙の中身の高さに入る所で、字の行を切らずに次の紙へ続ける。紙ごとに上の余白を空け、CSS の改ページの所で切る
import { testBook, testPage } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { afterFrames } from "./helpers/frames"
import { rightSidePanel } from "./helpers/side-panel"
import { pickFromMenu } from "./helpers/stage-menu"
import { openFirstBook } from "./helpers/url"

const LINES = 80
const HTML = `<html><head><style>p{margin:0;font-size:24px;line-height:1.4} p:nth-child(11){break-before:page}</style></head><body><main>${Array.from(
  { length: LINES },
  (_, i) => `<p>行 ${i + 1}</p>`,
).join("")}</main></body></html>`

test.use({
  books: [
    testBook("b1", "メモ", [
      testPage("@matomezu/html:html", "h1", { title: "長い", orientation: "portrait", html: HTML }),
    ]),
  ],
})

const sheets = (page: Page) => page.locator("[data-sheet]")

test("HTML のページは、紙の中身の高さに入る所で字の行を切らずに次の紙へ続け（改ページの指定の所では切り）、紙ごとに余白を空けて印刷区画に並べ、そのまま刷る", {
  tag: "@chromium",
}, async ({ page }) => {
  await openFirstBook(page)
  await pickFromMenu(page, "印刷プレビュー")
  await expect(rightSidePanel(page)).toContainText("印刷プレビュー")
  await expect(async () => expect(await sheets(page).count()).toBeGreaterThan(1)).toPass()
  // どの「行 N」も、行がまるごと見える紙がちょうど 1 枚ある（切れ目の行が切れていない・2 枚に重ねて出ていない）
  await expect
    .poll(() =>
      page.evaluate(() => {
        const seen = new Map<string, number>()
        for (const clip of document.querySelectorAll("[data-print-preview] [data-html-cut]")) {
          const box = clip.getBoundingClientRect()
          const frame = clip.querySelector("iframe")
          const doc = frame?.contentDocument
          if (!frame || !doc?.body) continue
          const at = frame.getBoundingClientRect()
          const scale = at.width / (frame.contentWindow?.innerWidth || at.width)
          // 行の箱（行の高さ）。切る所は px に切り上げるので、1px 未満の掛かりは見ない
          for (const p of doc.querySelectorAll("p")) {
            const r = p.getBoundingClientRect()
            const top = at.top + r.top * scale
            const bottom = at.top + r.bottom * scale
            if (top >= box.top - scale && bottom <= box.bottom + scale)
              seen.set(p.textContent ?? "", (seen.get(p.textContent ?? "") ?? 0) + 1)
          }
        }
        return [...seen.values()].filter(n => n === 1).length
      }),
    )
    .toBe(LINES)
  // 2 枚目は改ページを指定した「行 11」から始まる。どの紙も、切った所を紙の上の端から余白（24px）だけ下に置く
  const placed = await page.evaluate(() =>
    [...document.querySelectorAll("[data-print-preview] [data-html-cut]")].map(clip => {
      const sheet = clip.closest("[data-sheet]")!.getBoundingClientRect()
      const frame = clip.querySelector("iframe")!
      const at = frame.getBoundingClientRect()
      const scale = at.width / (frame.contentWindow?.innerWidth || at.width)
      const first = [...frame.contentDocument!.querySelectorAll("p")].find(
        p => at.top + p.getBoundingClientRect().top * scale >= clip.getBoundingClientRect().top - scale,
      )
      return { gap: (clip.getBoundingClientRect().top - sheet.top) / scale, first: first?.textContent }
    }),
  )
  expect(placed[1]?.first).toBe("行 11")
  for (const { gap } of placed) expect(gap).toBeCloseTo(24, 0)
  const count = await sheets(page).count()
  await page.emulateMedia({ media: "print" })
  await afterFrames(page)
  await expect(page.locator("[data-print-output]")).toHaveAttribute("data-print-output", String(count))
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1")
  expect(pdf.match(/\/Type\s*\/Page\b/g)?.length).toBe(count)
  await page.emulateMedia({ media: "screen" })
})
