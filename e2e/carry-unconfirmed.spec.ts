// 書いてすぐ窓を離れる: まだ常駐に届いていない書き込みは、移った先の窓が運んで送る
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
