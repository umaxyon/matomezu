// 許可の問い: AI のプログラムのフックがツールの使用の許可を求めて待つと、しおりと鳥の「?」が出る。
// どちらからでもダイアログが開き、許す・断るを押すと、待っているフックに答えが返り、しおりと「?」が消える
import { aiAuth, expect, type Page, test } from "./fixtures"
import { joinParticipant } from "./helpers/ai"
import { pickFromMenu } from "./helpers/stage-menu"
import { openFirstBook } from "./helpers/url"

const ASKS = "AI が許可を求めています"
const BALLOON = "許可の問いに答える"

// セッション session のフックとして、鍵 tool のツールの許可を求め、答えを待つ
async function ask(page: Page, session: string, tool: string, call: Record<string, unknown>) {
  const post = (path: string, data: object) => page.request.post(path, { headers: aiAuth(), data, timeout: 60_000 })
  await post("/api/ai/context-use", { sessionId: session, event: "permission-asked", tool })
  return { answered: post("/api/ai/permission-wait", { sessionId: session, tool, call }).then(res => res.json()) }
}

test("しおりか鳥の「?」から許可の問いに答えると、待っているフックに答えが返り、問いが消える", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await joinParticipant(page, "ひよこ")
  const session = "s-ひよこ"
  const bookmark = page.getByRole("button", { name: ASKS })
  const dialog = page.getByRole("dialog", { name: ASKS })

  const command = await ask(page, session, "A", {
    kind: "command",
    reason: "依存パッケージを入れる",
    text: "bun install --frozen-lockfile",
    subagent: true,
  })
  await expect(bookmark).toHaveCount(1)
  const edit = await ask(page, session, "B", {
    kind: "edit",
    name: "src/config.ts",
    text: "-const retries = 3\n+const retries = 5",
  })
  await bookmark.click()
  await expect(dialog).toContainText("bun install --frozen-lockfile")
  await expect(dialog).toContainText("のサブエージェント")
  await expect(dialog).toContainText("ほかに 1 件")
  await dialog.getByRole("textbox", { name: "断る理由" }).fill("あとで")
  await dialog.getByRole("button", { name: "断る" }).click()
  expect(await command.answered).toEqual({ decision: "deny", message: "あとで" })

  // 続けて次の問いが出る。閉じるだけなら答えず、鳥の「?」からまた開ける
  await expect(dialog).toContainText("const retries = 5")
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await pickFromMenu(page, "コントロールセンター")
  const balloon = page.getByRole("listitem").filter({ hasText: "ひよこ" }).getByRole("button", { name: BALLOON })
  await balloon.click()
  await expect(dialog).toContainText("src/config.ts")
  await dialog.getByRole("button", { name: "許す" }).click()
  expect(await edit.answered).toEqual({ decision: "allow" })
  await expect(dialog).toHaveCount(0)
  await expect(balloon).toHaveCount(0)
  await expect(bookmark).toHaveCount(0)
})
