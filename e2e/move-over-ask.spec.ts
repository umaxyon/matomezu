// AI の上書きの頼み: 郵便に動かす物の場所と消える物が出て、許すと上書きし、書庫の「元に戻す」で元に戻る。
// 消える物をほかの窓で直している間は行わず、郵便を残す。頼みを見る窓は、どのブックも開いていない（中身を持たない）
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../test/lineup"
import { expect, test } from "./fixtures"
import { aiPerform, aiWrite, fullIds } from "./helpers/ai"
import { pagesIn } from "./helpers/books"
import { openLibraryScreen } from "./helpers/library"
import { letter } from "./helpers/mail"
import { animationsDone } from "./helpers/motion"
import { items } from "./helpers/paper"
import { storedBook } from "./helpers/stored"
import { bookScreenUrl, CONTROL_CENTER_URL } from "./helpers/url"

const box = {
  id: "x1",
  item: "@matomezu/box:shape-nest-box",
  x: 200,
  y: 200,
  w: 200,
  h: 100,
  props: {},
  blocks: [{ id: "x1-b0", text: "一" }],
}
const BOOKS = [
  testBook("old", "企画書", [
    drawingPage("o1", { title: "古い表", items: [box] }),
    drawingPage("o2", { title: "予算" }),
  ]),
  testBook("new", "新しい企画書", [drawingPage("n1", { title: "表" })]),
]
// 印刷の設定を持つ、ブックの外のページと、それが入っている 1 枚だけのバインダ
const SETTINGS = { "@matomezu/base:print-preview-flow": "row" }
const OUTSIDE = [
  drawingPage("x9", { title: "予算", settings: SETTINGS } as never),
  { ...testBinder("lone", "元の束", SLIDE, testPage(SLIDE, "s1", { title: "扉" })), settings: SETTINGS },
  testBinder("to", "先の束", SLIDE, testPage(SLIDE, "t1", { title: "扉" })),
]
test.use({ books: [BOOKS, { option: true }], outsidePages: [OUTSIDE, { option: true }] })

test("AI の上書きの頼みに、動かす物の場所と消える物が出る。直している間は行わず、許すと上書きし、書庫の「元に戻す」で戻る", async ({
  page,
  context,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const ai = async (action: string, args: object) => {
    const done = await aiPerform(page, { action: `@matomezu/base:${action}`, args })
    expect(done, JSON.stringify(done)).toMatchObject({ ok: true })
    return (await fullIds(page, done.result)) as { folder: string }
  }
  const { folder: drafts } = await ai("folder-create", { title: "下書き", into: "library-home" })
  const { folder: docs } = await ai("folder-create", { title: "資料", into: "library-home" })
  await ai("entry-move", { entry: "old", into: docs })
  await ai("entry-move", { entry: "new", into: drafts })
  await ai("entry-rename", { entry: "new", title: "企画書" })
  const args = { entry: "new", into: docs, replaces: "old" }
  const action = "@matomezu/base:entry-move-over"
  expect((await aiPerform(page, { action, args })).ok).toBe(false)
  await ai("proposal-ask", {
    from: "a",
    title: "企画書を差し替えたい",
    body: "新しい版ができました",
    change: { action, args },
  })

  await page.getByRole("button", { name: "企画書を差し替えたい", exact: true }).first().click()
  const mail = letter(page)
  await expect(mail).toContainText("新しい版ができました")
  await expect(mail).toContainText("企画書 > 場所")
  await expect(mail).toContainText("消えるブック")
  await expect(mail).toContainText("予算")
  await expect(mail.getByRole("listitem")).toHaveText([
    "ゴミ箱には入りません（書庫の「元に戻す」で戻せます）",
    "消える物に付いた付箋や印は、元に戻しても戻りません",
  ])
  if (process.env.SHOT) {
    await animationsDone(page)
    await page.screenshot({ path: `${process.env.SHOT}/move-over.png` })
  }

  const allow = mail.getByRole("button", { name: "この 1 回を許す" })
  const other = await context.newPage()
  await other.goto(bookScreenUrl("old", "o1"))
  await items(other).filter({ hasText: "一" }).locator("[data-block]").dblclick()
  await expect(other.getByLabel("ブロックを書く")).toBeVisible()
  const write = {
    action: "@matomezu/box:block-update",
    args: { box: "x1", block: "x1-b0", props: { text: "AI" } },
    on: { page: "o1" },
  }
  await expect.poll(async () => (await aiWrite(page, write)).reason).toBe("being-edited")
  await page.bringToFront()
  await allow.click()
  await expect(page.getByRole("alert").filter({ hasText: "直している最中です" })).toBeVisible()
  await expect(allow).toBeEnabled()
  expect((await storedBook(page.request, "old"))?.id).toBe("old")
  await other.keyboard.press("Escape")
  await expect(other.getByLabel("ブロックを書く")).toHaveCount(0)
  await other.close()

  await allow.click()
  await expect(mail).toContainText("許した")
  await expect.poll(async () => await storedBook(page.request, "old")).toBeUndefined()
  await openLibraryScreen(page)
  await page.getByRole("button", { name: "書庫で元に戻す" }).click()
  await expect.poll(async () => (await storedBook(page.request, "old"))?.id).toBe("old")
})

test("利用者が自分で上書きするときも、消える物をほかの窓で直している間は断り、訳をトーストで知らせる", async ({
  page,
  context,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const ai = async (action: string, args: object) => {
    const done = await aiPerform(page, { action: `@matomezu/base:${action}`, args })
    expect(done, JSON.stringify(done)).toMatchObject({ ok: true })
    return (await fullIds(page, done.result)) as { folder: string }
  }
  const { folder: docs } = await ai("folder-create", { title: "資料", into: "library-home" })
  await ai("entry-move", { entry: "old", into: docs })
  await ai("entry-rename", { entry: "new", title: "企画書" })
  const other = await context.newPage()
  await other.goto(bookScreenUrl("old", "o1"))
  await items(other).filter({ hasText: "一" }).locator("[data-block]").dblclick()
  await expect(other.getByLabel("ブロックを書く")).toBeVisible()
  const write = {
    action: "@matomezu/box:block-update",
    args: { box: "x1", block: "x1-b0", props: { text: "AI" } },
    on: { page: "o1" },
  }
  await expect.poll(async () => (await aiWrite(page, write)).reason).toBe("being-edited")

  await page.bringToFront()
  await openLibraryScreen(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  const over = async () => {
    const from = (await home.getByRole("button", { name: "企画書", exact: true }).boundingBox())!
    const to = (await home.getByRole("button", { name: "資料", exact: true }).boundingBox())!
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 })
    await page.mouse.up()
    const asked = page.getByRole("alertdialog", { name: "同じ名前があります" })
    await asked.getByRole("button", { name: "上書き" }).click()
  }
  await over()
  const told = page.getByRole("alert").filter({ hasText: "移動できません" })
  await expect(told).toContainText("直している最中です")
  await expect(page.getByRole("alert").filter({ hasText: "保存できませんでした" })).toHaveCount(0)
  await expect(home.getByRole("button", { name: "企画書", exact: true })).toBeVisible()
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/refused.png` })

  await other.keyboard.press("Escape")
  await expect(other.getByLabel("ブロックを書く")).toHaveCount(0)
  await other.close()
  await over()
  await expect.poll(async () => await storedBook(page.request, "old")).toBeUndefined()
})

test("ブックの外のページの上書きの頼みに、印刷の設定が戻る事と、空になるバインダが消える事が出て、許すとそのとおりになる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const ask = async (title: string, args: object) => {
    const change = { action: "@matomezu/base:entry-move-over", args }
    const done = await aiPerform(page, {
      action: "@matomezu/base:proposal-ask",
      args: { from: "a", title, body: "まとめるため", change },
    })
    expect(done, JSON.stringify(done)).toMatchObject({ ok: true })
    await page.getByRole("button", { name: title, exact: true }).first().click()
    await expect(letter(page)).toContainText(title)
  }
  const mail = letter(page)
  const allow = mail.getByRole("button", { name: "この 1 回を許す" })
  await ask("ページを差し替えたい", { entry: "x9", into: "old", replaces: "o2" })
  await expect(mail).toContainText("消えるページ")
  await expect(mail.getByRole("listitem").filter({ hasText: "印刷の設定" })).toHaveCount(1)
  await allow.click()
  await expect(mail).toContainText("許した")
  await expect.poll(async () => pagesIn((await storedBook(page.request, "old"))!).map(p => p.id)).toEqual(["o1", "x9"])

  await ask("扉を差し替えたい", { entry: "s1", into: "to", replaces: "t1" })
  await expect(mail.getByRole("listitem").filter({ hasText: "空になる元のバインダ「元の束」も消えます" })).toHaveCount(
    1,
  )
  if (process.env.SHOT) {
    await animationsDone(page)
    await page.screenshot({ path: `${process.env.SHOT}/emptied.png` })
  }
  await allow.click()
  await expect(mail).toContainText("許した")
})
