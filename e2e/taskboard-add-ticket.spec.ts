// タスクボードの題の帯のチケット追加: 押すとプロジェクトに付ける伝言のスタンドが、チケットを足す依頼アクションを添えて開き、
// 選んだレーン・タグだけを添えて付け、吹き出しを出す（送り先の鳥は出さない）。送り先の AI には、依頼アクションを頭に置いた伝言が届く
import { expect, joinedAiAuth, test } from "./fixtures"
import { aiPerform, langWritten } from "./helpers/ai"
import { linesOf } from "./helpers/lines"
import { tellStand } from "./helpers/note"
import { storedRecords } from "./helpers/stored"
import { addProject, boardEntered } from "./helpers/taskboard"
import { CONTROL_CENTER_URL } from "./helpers/url"

test("チケット追加から、レーンとタグを選んで依頼アクションを添えた伝言を付ける", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  // レーンとタグの名前はプロジェクトを作るときの言語で決まる
  await langWritten(page, "matomezu:ja")
  await addProject(page)
  const first = (await storedRecords<{ id: string }>(page.request, "@matomezu/taskboard:project"))[0]!
  const board = page.locator(`[data-board="${first.id}"]`)
  await boardEntered(board)
  await board.getByRole("button", { name: "チケット追加" }).click()
  const stand = tellStand(page)
  await expect(stand.getByText("チケットを足す")).toBeVisible()
  // 題の帯は狭いので、送り先の鳥は出さない
  await expect(page.locator("[data-recipient-bird]")).toHaveCount(0)
  // どれも初めはおまかせ
  await expect(stand.getByLabel("レーン")).toHaveValue("")
  await stand.getByRole("button", { name: /おまかせ/ }).click()
  await stand.getByRole("checkbox", { name: "タスク" }).check()
  await stand.getByLabel("レーン").selectOption({ label: "未着手" })
  await stand.getByRole("textbox", { name: "伝言" }).fill("ログインの画面を直す")
  await stand.getByRole("button", { name: "伝言", exact: true }).click()
  await expect(stand).toHaveCount(0)
  // 付けたあとは、ボタンのそばに吹き出しが出る
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("ログインの画面を直す")
  const auth = await joinedAiAuth()
  type Awaited = { brief: string; annotation: { props: { request?: { args: Record<string, unknown> } } } }
  const awaiting = async () =>
    (
      (await (await page.request.get("/api/ai/awaiting?session=e2e-ai", { headers: auth })).json()) as {
        awaiting: Awaited[]
      }
    ).awaiting
  await expect.poll(async () => (await awaiting())[0]?.brief).toBe("[asks ticket-add] ログインの画面を直す")
  // 選んだレーンとタグだけを添える（ストーリーはおまかせ）
  const args = (await awaiting())[0]?.annotation.props.request?.args ?? {}
  expect(Object.keys(args).sort()).toEqual(["lane", "project", "tags"])
})

test("長い名前のストーリーがあっても、どちらのタブでも選ぶ箱の見出しは折り返さず、箱はスタンドの中に収まる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await langWritten(page, "matomezu:ja")
  await addProject(page)
  const first = (await storedRecords<{ id: string }>(page.request, "@matomezu/taskboard:project"))[0]!
  const name = "長い名前のストーリーでも見出しは一行で出る事の確認"
  const added = await aiPerform(page, { action: "@matomezu/taskboard:story-add", args: { project: first.id, name } })
  expect(added.ok).toBe(true)
  const board = page.locator(`[data-board="${first.id}"]`)
  await boardEntered(board)
  await board.getByRole("button", { name: "チケット追加" }).click()
  const stand = tellStand(page)
  const story = stand.getByLabel("ストーリー")
  await expect(story.getByRole("option", { name })).toBeAttached()
  for (const tab of ["管理者経由", "個別指示"]) {
    await stand.getByRole("tab", { name: tab }).click()
    await expect(stand.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true")
    for (const heading of ["レーン", "タグ", "ストーリー"]) {
      const lines = await linesOf(stand.getByText(heading, { exact: true }))
      expect(lines, `${tab} の ${heading}`).toBe(1)
    }
    const [box, around] = [(await story.boundingBox())!, (await stand.boundingBox())!]
    expect(box.x + box.width).toBeLessThanOrEqual(around.x + around.width)
  }
})
