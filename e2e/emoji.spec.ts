// 絵文字: 紙の上の文字の絵文字は、選んだ絵文字セット（既定 Noto）の絵を 1em の箱に描く。字は箱の中にそのまま残る
import { BOOK_SCREEN_URL, expect, test } from "./fixtures"
import { addList, addRow } from "./helpers/list"

test("リストの行のキャプションと本文の絵文字は Noto の絵で 1em に描き、字は残る", async ({ page }) => {
  await page.goto(BOOK_SCREEN_URL)
  const list = await addList(page, "発表")
  await addRow(page, list, "準備 👍🏽", "当日 🎉")
  const row = list.getByRole("listitem")
  await expect(row).toHaveText("準備 👍🏽当日 🎉")
  const party = row.getByText("🎉", { exact: true })
  await expect(party).toHaveCSS("background-image", /files\/base\/emoji\/noto\/emoji_u1f389\.svg/)
  await expect(row.getByText("👍🏽", { exact: true })).toHaveCSS(
    "background-image",
    /files\/base\/emoji\/noto\/emoji_u1f44d_1f3fd\.svg/,
  )
  const box = await party.boundingBox()
  const size = await party.evaluate(e => Number.parseFloat(getComputedStyle(e).fontSize))
  expect(box?.width).toBeCloseTo(size, 0)
})
