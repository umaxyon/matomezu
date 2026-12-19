// 書いてすぐ窓を離れる: まだ常駐に届いていない書き込みは、移った先の窓が運んで送る。ほかのサイトへ移るときも、まだの最初の 1 つは窓が閉じても届くように送る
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

test("常駐に届く前にほかのサイトへ移っても、まだ送り届けていない最初の書き込みは常駐に残る", async ({
  page,
  context,
  browserName,
}) => {
  // 窓を開いたときの設定のほかの書き込みは、離れるまで届かなかったことにする。
  // 離れるときに窓が閉じても届くように送った物は、Chromium ではここを通らず、WebKit では通るので、WebKit では離れ始めたら通す
  let refused = 0
  let leaving = false
  await context.route("**/api/perform", async route => {
    if (leaving || route.request().postData()?.includes("@matomezu/base:settings-set")) return await route.continue()
    refused += 1
    await route.abort()
  })
  await page.goto(bookScreenUrl("carry-a", "carry-a1"))
  await addBox(page, 200, 150, "閉じる前の箱")
  await expect.poll(() => refused).toBeGreaterThan(0)
  // 移った先は matomezu の画面でないので、運んだ物を送る窓は無い。届くのは、最初の書き込み（箱を置いた物）だけ
  leaving = browserName === "webkit"
  await page.goto("/api/books-for-test")
  await expect.poll(async () => (await storedBook(page.request, "carry-a")).lineup[0].items?.length ?? 0).toBe(1)
})
