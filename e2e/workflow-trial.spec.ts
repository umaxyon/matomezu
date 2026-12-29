// ワークフローの試験: ワークフローの画面の［この文を試す］から始めると、試験用プロジェクトへ文を写して課題を頼み、
// AI の質問に画面が答え、クローズリクエストが来たら報告を採点して片付け、結果の行を残す
import { expect, test } from "./fixtures"
import { aiPerform, joinParticipant } from "./helpers/ai"
import { storedRecords } from "./helpers/stored"
import { addProject, boardEntered, showStoryMap } from "./helpers/taskboard"
import { CONTROL_CENTER_URL, openFirstBook } from "./helpers/url"

const TRIAL = "@matomezu/model-trial:trial"
const PROJECT = "@matomezu/taskboard:project"
const WORKFLOW = "@matomezu/workflow:workflow"

test("この文を試すと、写した文で AI が作業し、質問に画面が答え、100 点の行を残して片付ける", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  const who = await joinParticipant(page, "sub_a")
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  const original = (await storedRecords<{ id: string }>(page.request, PROJECT))[0]?.id
  const board = page.locator(`[data-board="${original}"]`)
  await showStoryMap(board)
  await boardEntered(board)
  await board.getByRole("button", { name: "ワークフロー", exact: true }).click()
  await page.getByRole("button", { name: "この文を試す" }).click()
  const dialog = page.getByRole("dialog", { name: "ワークフローの試験" })
  const add = dialog.getByRole("combobox", { name: "合格の条件を足す" })
  await add.selectOption("within")
  await add.selectOption("includes")
  await dialog.getByRole("textbox", { name: "報告に … を含む" }).fill("変えた所")
  await dialog.getByRole("button", { name: "開始する" }).click()
  await expect(dialog).toContainText("ワークフローの試験中: 作業しています")
  const scene = (at: number) => dialog.getByRole("listitem").nth(at).getByRole("img")
  await expect(scene(0)).toHaveAccessibleName("進み中")

  const [trial] = await storedRecords<{ project: string; ticket: string }>(page.request, TRIAL)
  if (!trial) throw new Error("試験が無い")
  const copied = (await storedRecords<{ id: string; git?: string }>(page.request, WORKFLOW)).find(
    w => w.id === trial.project,
  )
  expect(copied?.git).toBe("none")
  const act = async (action: string, args: object, on?: object) => {
    const done = await aiPerform(page, { action, args, ...(on ? { on } : {}) }, who.headers)
    expect(done, JSON.stringify(done)).toMatchObject({ ok: true })
  }
  const read = await page.request.get(`/api/ai/records?kind=%40matomezu%2Ftaskboard%3Aticket&id=${trial.ticket}`, {
    headers: { ...who.headers, "X-Matomezu-Tool": "read_records" },
  })
  expect(read.ok(), await read.text()).toBe(true)
  await act("@matomezu/question:question-ask", {
    title: "開始の時刻",
    questions: [
      {
        title: "時刻",
        question: "開始は何時にしますか？",
        choices: { pick: "one", options: [{ label: "18:30", recommended: true }, { label: "19:30" }] },
      },
    ],
  })
  await expect(dialog).toContainText("ワークフローの試験中: 答えを受けて作業しています")
  await expect(scene(0)).toHaveAccessibleName("できた")
  await expect(scene(1)).toHaveAccessibleName("できた")
  await expect(scene(2)).toHaveAccessibleName("進み中")
  await expect(scene(3)).toHaveAccessibleName("まだ")
  await act(
    "@matomezu/taskboard:ticket-update",
    { bodyAppend: "\n決まった事: 19:30 に始める\nNotice: Reading club, Room 2, 19:30" },
    { record: trial.ticket },
  )
  await act("@matomezu/base:close-request-open", {
    title: "お知らせを書いた",
    body: "変えた所: お知らせの行を足した",
    checked: ["時刻"],
    unchecked: [],
    delivery: { kind: "no-changes" },
  })

  await expect(dialog.getByRole("row").nth(1)).toContainText("100")
  await expect(dialog.getByRole("row").nth(1)).toContainText("2 / 2")
  await expect(dialog.getByRole("row").nth(1)).toContainText("今と同じ")
  await expect(dialog).toContainText("Notice: Reading club, Room 2, 19:30")
  await expect.poll(() => storedRecords(page.request, TRIAL)).toEqual([])
  await expect
    .poll(async () => (await storedRecords<{ id: string }>(page.request, PROJECT)).map(p => p.id))
    .toEqual([original])
  expect(await storedRecords(page.request, "@matomezu/base:mail")).toEqual([])
})
