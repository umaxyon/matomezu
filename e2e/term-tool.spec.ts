// 用語の道具: 右プレスメニューの「用語」。開いている所のプロジェクトの用語集が Off の間は押せない（灰色）。
// On にして用語の道具にすると、チケットの本文の用語に点線が付き、押すと用語・分類・意味の吹き出しが出る。本文は押しても書き始めない
import { expect, type Page, test } from "./fixtures"
import { userPerform } from "./helpers/ai"
import { storedBooks } from "./helpers/stored"
import { picker, pickTool } from "./helpers/tool-picker"
import { CONTROL_CENTER_URL, ticketUrl } from "./helpers/url"

const GLOSSARY_TAB = /^(プロジェクト用語集|Project glossary)$/

// 点線を引いた字の数と、その初めの字の画面の真ん中
const termSpots = (page: Page) =>
  page.evaluate(() => {
    const lit = CSS.highlights.get("matomezu-term")
    const first = lit ? ([...lit][0] as Range | undefined) : undefined
    const r = first?.getBoundingClientRect()
    return {
      count: lit?.size ?? 0,
      text: first?.toString() ?? "",
      x: r ? r.x + r.width / 2 : 0,
      y: r ? r.y + r.height / 2 : 0,
    }
  })

test("用語集が Off の間は押せず、On にすると用語の道具で本文の用語に点線が付き、押すと意味の吹き出しが出る", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const project = (await userPerform(page, "@matomezu/taskboard:project-add", { name: "P" })).result?.project ?? ""
  const body = "郵便箱に届いた手紙を読む。\n\nもう一度 郵便箱 を開く。\n\n**郵便**箱 は太字で分かれる。"
  const added = await userPerform(page, "@matomezu/taskboard:ticket-add", {
    project,
    name: "t",
    lane: "unsorted",
    body,
  })
  const ticket = added.result?.ticket ?? ""
  await page.goto(ticketUrl(ticket))
  await expect(page.getByText("郵便箱に届いた手紙を読む。")).toBeVisible()
  await page.keyboard.press("Space")
  await expect(picker(page).getByRole("button", { name: "用語" })).toBeDisabled()
  await page.keyboard.press("Escape")

  expect((await userPerform(page, "@matomezu/project-glossary:glossary-switch", { project, state: "on" })).ok).toBe(
    true,
  )
  const glossary = (await storedBooks(page.request)).flatMap(b => b.lineup).find(p => GLOSSARY_TAB.test(p.title ?? ""))!
  const set = { term: "郵便箱", meaning: "届いた `mail` を置く所", category: "画面" }
  expect((await userPerform(page, "@matomezu/project-glossary:term-set", set, { page: glossary.id })).ok).toBe(true)
  await page.keyboard.press("Space")
  await pickTool(page, "用語")
  await expect(picker(page)).toHaveCount(0)

  // 太字で分かれた語にも引く
  await expect.poll(async () => (await termSpots(page)).count).toBe(3)
  const spot = await termSpots(page)
  expect(spot.text).toBe("郵便箱")
  await page.mouse.click(spot.x, spot.y)
  const bubble = page.getByRole("dialog", { name: "郵便箱" })
  await expect(bubble).toBeVisible()
  await expect(bubble).toContainText("画面")
  await expect(bubble).toContainText("届いた mail を置く所")
  // 点線の字を押しても本文は書き始めない
  await expect(page.getByRole("textbox")).toHaveCount(0)
  // 外を押すと閉じる
  await page.mouse.click(spot.x, spot.y + 200)
  await expect(bubble).toHaveCount(0)
  // 点線の外の押しは中の物が受ける（ダブルクリックで字を選べる）
  await page.getByText("太字で分かれる。").dblclick()
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString() ?? "")).not.toBe("")
  // 点線の字の上で押し始めたのは受け、字は選ばない
  await page.evaluate(() => window.getSelection()?.removeAllRanges())
  await page.mouse.dblclick(spot.x, spot.y)
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("")
})
