// 自動判定の断り: 断られて AI が止まると、しおりと鳥の「!」が出る。どちらからも開くダイアログで断られた操作とわけを見て、「印を消す」と消える
import { aiAuth, expect, test } from "./fixtures"
import { aiView, joinParticipant } from "./helpers/ai"
import { pickFromMenu } from "./helpers/stage-menu"
import { openFirstBook } from "./helpers/url"

test("断られて止まった AI の鳥の「!」としおりから、断られた操作とわけを見て、印を消す", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  const { headers } = await joinParticipant(page, "ひよこ")
  await aiView(page, headers) // 呼ばれた事の無い参加者の鳥は眠っていて、「!」を出さない
  const post = (path: string, data: object) => page.request.post(path, { headers: aiAuth(), data })
  const sessionId = "s-ひよこ"
  await post("/api/ai/tool-denied", {
    sessionId,
    id: "t1",
    call: { kind: "command", reason: "取り込みを頼む", text: "bun scripts/merge-request.ts --ticket M-0841 --done" },
    reason: "[No rule named] The user may be able to clear the block by asking for the action",
  })
  const bookmark = page.getByRole("button", { name: "AI が自動モードに断られて止まっています" })
  await post("/api/ai/context-use", { sessionId, event: "turn-ended", lastTools: ["t1"] })
  await expect(bookmark).toHaveCount(1)

  await pickFromMenu(page, "コントロールセンター")
  const row = page.getByRole("listitem").filter({ hasText: "ひよこ" })
  const mark = row.getByRole("button", { name: "自動モードに断られて停止" })
  await mark.hover()
  await expect(page.getByText("自動モードに断られて停止").first()).toBeVisible()
  await mark.click()
  const dialog = page.getByRole("dialog", { name: "ひよこ が自動モードに断られて止まっています" })
  await expect(dialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)

  await bookmark.click()
  await expect(dialog).toContainText("bun scripts/merge-request.ts --ticket M-0841 --done")
  await expect(dialog).toContainText("[No rule named]")
  await dialog.getByRole("button", { name: "印を消す" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(bookmark).toHaveCount(0)
  await expect(mark).toHaveCount(0)
})
