// スライドに置いたリスト: 紙の上のリストと同じく、「＋」で行を足し、行のチェックを押せる（スライドの紙は支援技術から隠しているので、要素は CSS で探す）
import { SLIDE, testBinder, testBook, testPage } from "../test/lineup"
import { expect, joinedAiAuth, test } from "./fixtures"
import { aiWrite } from "./helpers/ai"
import { openFirstBook } from "./helpers/url"

test.use({
  books: [
    testBook("b1", "スライド", [
      testBinder(
        "b1-slides",
        "スライド",
        SLIDE,
        testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }),
      ),
    ]),
  ],
})

test("スライドのリストに「＋」で行を足し、チェックリストにすると行のチェックを押せる", async ({ page }) => {
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  const perform = (action: string, args: object) => aiWrite(page, { action, args, on: { page: "p1" } }, ai)
  const placed = await perform("@matomezu/slide:slide-place", {
    item: "@matomezu/list:shape-list",
    at: { x: 40, y: 40 },
    props: { caption: "今週やること" },
  })
  const id = placed.result.item as string
  // 左のページの一覧の小さな絵にも同じリストが描かれるので、ステージの形（data-item）の中を探す
  const list = page.locator(`[data-item="${id}"]`)
  await list.locator('button[aria-label="行の追加"]').click()
  const dialog = page.getByRole("dialog", { name: "行の追加" })
  await dialog.getByLabel("キャプション", { exact: true }).fill("資料を集める")
  await dialog.getByRole("button", { name: "追加" }).click()
  await expect(dialog).toBeHidden()
  const row = list.locator("[data-row]")
  await expect(row).toHaveText(["資料を集める"])

  await perform("@matomezu/slide:slide-update", { item: id, props: { checklist: true } })
  await list.locator('input[type="checkbox"]').click()
  await expect(row).toHaveAttribute("data-checked", "true")
})
