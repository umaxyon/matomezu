// 書いてすぐ窓を離れる: まだ常駐に届いていない書き込みは、移った先の窓が運んで送る。窓を閉じるときは、まだの物をまとめて、窓が閉じても届くように送る
import { drawingPage, testBook } from "../test/lineup"
import { expect, test } from "./fixtures"
import { addBox } from "./helpers/paper"
import { storedBook } from "./helpers/stored"
import { bookScreenUrl } from "./helpers/url"

test.use({ books: [testBook("carry-a", "運ぶブック", [drawingPage("carry-a1", { title: "図" })])] })

test("常駐に届く前に別の URL へ移っても、移った先の窓が書き込みを送り、常駐に残る", async ({ page }) => {
  // 書いた窓（最初に送ってきた窓の id）の書き込みは、離れるときの物も含めて全部届かなかったことにする
  let first: string | undefined
  await page.route("**/api/perform", async route => {
    const client = JSON.parse(route.request().postData() ?? "{}").client
    first ??= client
    if (client === first) await route.abort()
    else await route.continue()
  })
  await page.goto(bookScreenUrl("carry-a", "carry-a1"))
  await addBox(page, 200, 150, "運ぶ箱")
  await expect.poll(() => first).toBeDefined()

  await page.goto(bookScreenUrl("carry-a", "carry-a1"))
  await expect(page.locator("[data-item]", { hasText: "運ぶ箱" }).first()).toBeVisible()
  await expect.poll(async () => JSON.stringify(await storedBook(page.request, "carry-a"))).toContain("運ぶ箱")
})

test("応答を待つ間に、箱を置いて字を書いて窓を閉じても、箱も字も常駐に残る", async ({ page, context }) => {
  // 窓を開いたときの設定のほかの書き込みは、離れるまで答えない
  let held = 0
  await context.route("**/api/perform", async route => {
    if (route.request().postData()?.includes("@matomezu/base:settings-set")) return await route.continue()
    held += 1
  })
  await page.goto(bookScreenUrl("carry-a", "carry-a1"))
  await addBox(page, 200, 150, "閉じる前の箱")
  await expect.poll(() => held).toBeGreaterThan(0)
  await page.close({ runBeforeUnload: true })
  await expect.poll(async () => JSON.stringify(await storedBook(context.request, "carry-a"))).toContain("閉じる前の箱")
})
