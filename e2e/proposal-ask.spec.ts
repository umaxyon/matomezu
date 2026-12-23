// 許しを求める提案: AI が利用者だけの変更を 1 つ頼むと、郵便の中に理由と変わる所が出て、利用者がその 1 回を許すか断る。
// 許すと 1 度だけ行われ、送ったあとに値が変わっていれば行わずにトーストで知らせる。断るときは理由を書ける
import { expect, type Page, test } from "./fixtures"
import { aiPerform, joinParticipant, userPerform } from "./helpers/ai"
import { letter } from "./helpers/mail"
import { animationsDone } from "./helpers/motion"
import { storedRecords } from "./helpers/stored"
import { CONTROL_CENTER_URL } from "./helpers/url"

const T = (id: string) => `@matomezu/taskboard:${id}`
type Lane = { kind: string; id: string; name: string; prompt: string }
type Tag = { id: string; color: string }
type Project = { id: string; workingLane: string; lanes: Lane[]; tags: Tag[] }

const projectOf = async (page: Page, id: string) =>
  (await storedRecords<Project>(page.request, T("project"))).find(p => p.id === id)!
const promptOf = (p: Project) => p.lanes.find(l => l.id === p.workingLane)?.prompt
const withPrompt = (p: Project, prompt: string) => ({
  lanes: p.lanes.map(l => (l.id === p.workingLane ? { ...l, prompt } : l)),
})

test("AI が頼んだ変更を郵便で見て、許すと 1 度だけ変わり、変わっていれば行わず、断ると理由が残る", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const id =
    (await userPerform(page, T("project-add"), { name: "見本" }, undefined, { lang: "ja" })).result?.project ?? ""
  const write = async (prompt: string) => {
    const done = await userPerform(page, T("project-update"), withPrompt(await projectOf(page, id), prompt), {
      record: id,
    })
    expect(done, JSON.stringify(done)).toMatchObject({ ok: true })
  }
  await write("一行目\n古い行")
  const ai = (await joinParticipant(page, "しらべ", {})).headers
  const askFor = async (title: string, args: object) => {
    const change = { action: T("project-update"), args, on: { record: id } }
    const direct = await aiPerform(page, change, ai)
    expect(direct.ok).toBe(false)
    const sent = await aiPerform(
      page,
      { action: "@matomezu/base:proposal-ask", args: { from: "しらべ", title, body: "手順を合わせるため", change } },
      ai,
    )
    expect(sent, JSON.stringify(sent)).toMatchObject({ ok: true })
    await page.getByRole("button", { name: title, exact: true }).first().click()
    await expect(letter(page)).toContainText(title)
  }
  const ask = async (title: string, prompt: string) => askFor(title, withPrompt(await projectOf(page, id), prompt))
  const mail = letter(page)

  await ask("レーンの文を直したい", "一行目\n新しい行")
  await expect(mail).toContainText("手順を合わせるため")
  await expect(mail).toContainText("プロジェクト 見本 > レーン「作業中」 > プロンプト")
  await expect(mail.locator("del")).toHaveText(["古い行"])
  await expect(mail.locator("ins")).toHaveText(["新しい行"])
  if (process.env.SHOT) {
    await animationsDone(page)
    await page.screenshot({ path: `${process.env.SHOT}/ask.png` })
  }
  await mail.getByRole("button", { name: "この 1 回を許す" }).click()
  await expect(mail).toContainText("許した")
  await expect(mail.getByRole("button", { name: "この 1 回を許す" })).toHaveCount(0)
  await expect.poll(async () => promptOf(await projectOf(page, id))).toBe("一行目\n新しい行")

  await ask("もう一度直したい", "AI の行")
  await write("利用者の行")
  await mail.getByRole("button", { name: "この 1 回を許す" }).click()
  await expect(page.getByRole("alert").filter({ hasText: "反映できませんでした" })).toBeVisible()
  expect(promptOf(await projectOf(page, id))).toBe("利用者の行")

  await ask("別の文にしたい", "AI の別の行")
  await mail.getByRole("textbox", { name: /断る理由/ }).fill("今の文でよい")
  await mail.getByRole("button", { name: "断る", exact: true }).click()
  await expect(mail).toContainText("断った")
  await expect(mail).toContainText("今の文でよい")
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/declined.png` })
  expect(promptOf(await projectOf(page, id))).toBe("利用者の行")

  // レーンを消すと一緒に起きる事と、タグの色の色見本
  const now = await projectOf(page, id)
  const color = now.tags[0]?.color === "danger" ? "warn" : "danger"
  await askFor("レーンとタグを直したい", {
    lanes: now.lanes.filter(l => l.id !== now.workingLane),
    workingLane: "none",
    tags: now.tags.map((t, i) => (i === 0 ? { ...t, color } : t)),
  })
  await expect(mail.getByRole("listitem")).toHaveText([
    "レーン「作業中」のチケットは、未分類になる",
    "ワークルームのカレントワークが、選び直されることがある",
  ])
  const swatch = mail
    .locator("ins")
    .filter({ hasText: /^色 \d$/ })
    .locator("span")
  await expect(swatch).toHaveCSS("width", "14px")
  await expect(swatch).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
  if (process.env.SHOT) {
    await swatch.scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${process.env.SHOT}/follows.png` })
  }
})
