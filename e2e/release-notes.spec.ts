// リリースノート: 完了したチケットの行を書くと、プロジェクトのブック（プロジェクト情報のバックヤード）ができ、
// 書庫の画面のプロジェクト情報のフォルダの下に映り、開ける。ストーリーの地図の下の［リリースノート］は、ブックができるまで押せず、押すとそのブックを開く
import { expect, test } from "./fixtures"
import { aiPerform, fullIds, userPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { storedRecords } from "./helpers/stored"
import { showStoryMap } from "./helpers/taskboard"
import { CONTROL_CENTER_URL } from "./helpers/url"

type Project = { id: string; name: string; lanes: { kind: string; id: string }[] }

test("行を書いたプロジェクトのブックを、ストーリーの地図の［リリースノート］と、書庫のプロジェクト情報から開ける", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<Project>(page.request, "@matomezu/taskboard:project")).length === 0)
    expect((await aiPerform(page, { action: "@matomezu/taskboard:project-add", args: {} })).ok).toBe(true)
  const project = (await storedRecords<Project>(page.request, "@matomezu/taskboard:project"))[0]!
  const lane = project.lanes.find(l => l.kind === "lane")!.id
  const board = page.locator(`[data-board="${project.id}"]`)
  await showStoryMap(board)
  const notes = board.getByRole("button", { name: "リリースノート" })
  await expect(notes).toBeDisabled()

  const added = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: project.id, name: "書いたチケット", lane },
  })
  expect(added.ok, JSON.stringify(added)).toBe(true)
  const ticket = (await fullIds(page, added.result)).ticket as string
  expect(
    (await aiPerform(page, { action: "@matomezu/taskboard:ticket-complete", args: {}, on: { record: ticket } })).ok,
  ).toBe(true)
  const written = await userPerform(page, "@matomezu/taskboard:release-note-write", {
    ticket,
    releaseNote: { state: "written", text: "行の文が出る" },
  })
  expect(written.ok, JSON.stringify(written)).toBe(true)

  await expect(notes).toBeEnabled()
  await notes.click()
  await expect(page.getByText("行の文が出る")).toBeVisible()

  await page.goto("/")
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "プロジェクト情報" }).dblclick()
  const info = page.getByRole("list", { name: "プロジェクト情報 の中身" })
  await expect(info.getByRole("button", { name: project.name })).toBeVisible()
  // 物を置かせないシステムフォルダなので、作るボタンの行を出さない
  await expect(page.getByRole("button", { name: "ブック新規作成" })).toHaveCount(0)
  await page.screenshot({ path: "test-results/release-notes-library.png" })
  await info.getByRole("button", { name: project.name }).dblclick()
  // 書庫から開くと最初のページ（管理者のノート）が出るので、リリースノートのタブに替える
  await page.getByRole("tab", { name: "リリースノート" }).click()
  await expect(page.getByText("行の文が出る")).toBeVisible()
})
