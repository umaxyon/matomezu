// 行き先がブックの外のページ・ブックの外のバインダの中のページの郵便を、郵便箱から開く。ブックの外のページへの変更提案郵便を、郵便箱から反映する
import { drawingPage, SLIDE, testBinder, testPage } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { letter, mailboxPane } from "./helpers/mail"
import { items } from "./helpers/paper"
import { openFirstBook, urlStages } from "./helpers/url"

// 2 つ目の要素が title を持つと、Playwright は並びを「値と設定の組」と読むので、並びは外で名付け、組の形で渡す
const OUTSIDE = [
  drawingPage("o1", {
    title: "外の図",
    items: [
      {
        id: "x1",
        item: "@matomezu/box:shape-nest-box",
        x: 200,
        y: 200,
        w: 200,
        h: 100,
        props: {},
        blocks: [{ id: "x1-b0", text: "一" }],
      },
    ],
  }),
  testBinder(
    "n1",
    "発表スライド",
    SLIDE,
    testPage(SLIDE, "n1a", { title: "表紙" }),
    testPage(SLIDE, "n1b", { title: "本題" }),
  ),
]

test.use({ outsidePages: [OUTSIDE, { option: true }] })

// 行き先 to の手紙 title を送り、しおりから開いて読む
async function read(page: Page, title: string, to: object) {
  await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "a", title, to } })
  await page.getByRole("button", { name: title, exact: true }).click()
  await expect(letter(page)).toContainText(title)
}

test("行き先がブックの外のページの手紙は「開く」でそのページを開き、鳥が来る。外のバインダの中のページも開く。郵便箱は下の段のまま", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await read(page, "外のページ", { page: "o1" })
  await letter(page).getByRole("button", { name: "開く", exact: true }).click()
  await expect.poll(() => urlStages(page).map(s => [s.b, s.p])).toEqual([[null, "o1"]])
  await expect(page.locator("[data-mail-bird]")).toBeVisible()
  await expect(mailboxPane(page)).toBeVisible()
  await read(page, "束の中のページ", { page: "n1b" })
  await letter(page).getByRole("button", { name: "開く", exact: true }).click()
  await expect.poll(() => urlStages(page).map(s => [s.b, s.p])).toEqual([[null, "n1b"]])
  await expect(page.locator("[data-mail-bird]")).toBeVisible()
  await read(page, "束", { book: "n1", page: "n1a" })
  await letter(page).getByRole("button", { name: "開く", exact: true }).click()
  await expect.poll(() => urlStages(page).map(s => [s.b, s.p])).toEqual([[null, "n1a"]])
})

test("「分割で開く」は、ブックの外のページを右のステージに開く", async ({ page }) => {
  await openFirstBook(page)
  await read(page, "外のページ", { page: "o1" })
  await letter(page).getByRole("button", { name: "分割で開く" }).click()
  await expect.poll(() => urlStages(page).map(s => s.p)).toEqual([expect.anything(), "o1"])
})

test("ブックの外のページだけを名指す変更提案郵便は、そのページを開いていなくても「反映」で変わる", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  const change = {
    action: "@matomezu/box:block-update",
    args: { box: "x1", block: "x1-b0", props: { text: "AI" } },
    on: { page: "o1" },
  }
  const sent = await aiPerform(page, {
    action: "@matomezu/base:proposal-send",
    args: { from: "E51", title: "外の箱の名前", page: "o1", changes: [change] },
  })
  expect(sent).toMatchObject({ ok: true })
  await page.getByRole("button", { name: "外の箱の名前", exact: true }).click()
  const mail = letter(page)
  await mail.getByRole("button", { name: "反映", exact: true }).click()
  await expect(mail).toContainText("反映済み")
  await mail.getByRole("button", { name: "開く", exact: true }).click()
  await expect.poll(() => urlStages(page).map(s => s.p)).toEqual(["o1"])
  await expect(items(page).filter({ hasText: "AI" })).toHaveCount(1)
})
