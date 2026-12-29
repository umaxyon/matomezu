import { cookieCode, expect, test } from "../fixtures"
import { openLibraryScreen } from "../helpers/library"
import { openNewBookDialog } from "../helpers/new-book"
import { storedBooks } from "../helpers/stored"
import { CONTROL_CENTER_URL } from "../helpers/url"

// 画面 cookie を持たないブラウザは、画面の入口（データも perform も）を断られ、画面に開き方の案内が出る。コードで画面 cookie を渡すと使える
test("画面 cookie を持たないブラウザは断られ、画面 cookie を渡すと使える", async ({ browser, host }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  expect((await page.request.get(`${host.url}/api/data`)).status()).toBe(403)
  expect((await page.request.post(`${host.url}/api/perform`, { data: {} })).status()).toBe(403)
  await page.goto(`${host.url}${CONTROL_CENTER_URL}`)
  await expect(page.getByRole("heading", { name: "matomezu の開き方" })).toBeVisible()
  await expect(page).toHaveTitle("matomezu の開き方")
  await expect(page.getByText(/^\$ matomezu open$/)).toBeVisible()

  const code = await cookieCode(host)
  await page.goto(`${host.url}/cookie?code=${code}`)
  await expect(page).not.toHaveURL(/cookie/)
  expect((await page.request.get(`${host.url}/api/data`)).status()).toBe(200)
  // 使ったコードはもう使えない
  expect((await page.request.get(`${host.url}/cookie?code=${code}`, { maxRedirects: 0 })).status()).toBe(403)
  await context.close()
})

// 開き方の案内のコピーを押すと、コマンドがクリップボードに入り、ボタンの字がしばらく替わる。Chromium にしか無いクリップボードの許可を使う
test("開き方の案内のコピーを押すと、コマンドがクリップボードに入り、ボタンの字がしばらく替わる", {
  tag: "@chromium",
}, async ({ browser, host }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(`${host.url}${CONTROL_CENTER_URL}`)
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: host.url })
  await page.getByRole("button", { name: "コピー" }).click()
  await expect(page.getByRole("button", { name: "コピーしました" })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("matomezu open")
  await expect(page.getByRole("button", { name: "コピー", exact: true })).toBeVisible()
  await context.close()
})

// 同じブラウザの別のタブで open の URL を開き、両方から書庫にブックを作る
test("もう一度 open しても先に開いた窓と新しい窓の両方で編集できる", async ({ page, context, host }) => {
  await page.goto("/")
  await openLibraryScreen(page)
  const next = await context.newPage()
  await next.goto(`${host.url}/cookie?code=${await cookieCode(host)}`)
  await openLibraryScreen(next)
  for (const [tab, title] of [
    [page, "First"],
    [next, "Second"],
  ] as const) {
    await tab.bringToFront()
    const dialog = await openNewBookDialog(tab)
    await tab.keyboard.type(title)
    await dialog.getByRole("button", { name: "作成" }).click()
    await expect.poll(async () => (await storedBooks(tab.request)).map(book => book.title)).toContain(title)
  }
})
