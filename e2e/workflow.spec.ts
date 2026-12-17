// ストーリーからワークフローを開き、Git の選択とプロンプトの変更を保存する
import type { Page } from "@playwright/test"
import { expect, test } from "./fixtures"
import { storedRecords } from "./helpers/stored"
import { addProject, boardEntered, showStoryMap } from "./helpers/taskboard"
import { CONTROL_CENTER_URL } from "./helpers/url"

async function openWorkflow(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  const project = (await storedRecords<{ id: string }>(page.request, "@matomezu/taskboard:project"))[0]!.id
  const board = page.locator(`[data-board="${project}"]`)
  await showStoryMap(board)
  await boardEntered(board)
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  await board.getByRole("button", { name: "ワークフロー", exact: true }).click()
  await expect(page.getByText("未設定", { exact: true })).toBeVisible()
  return { button, project }
}

test("ワークフローと PR の説明を開き、再クリックと Esc で閉じる", async ({ page }) => {
  const { button } = await openWorkflow(page)
  const help = page.getByRole("note")
  await button("ワークフローの説明").click()
  await expect(help).toContainText("AIに渡す指示")
  await button("ワークフローの説明").click()
  await expect(help).toHaveCount(0)
  await button("変更").click()
  await button("PR の説明").click()
  await expect(page.getByRole("dialog").getByRole("note")).toContainText("GitHub CLI")
  await page.keyboard.press("Escape")
  await expect(help).toHaveCount(0)
  await expect(page.getByRole("dialog", { name: "Git の使い方" })).toBeVisible()
})

test("ワークフローで Git を選び、専用の文を保存してから標準に戻す", async ({ page }) => {
  const { button, project } = await openWorkflow(page)
  await button("変更").click()
  await expect(page.getByRole("radio", { name: /完成したら本線/ })).toBeChecked()
  await page.getByRole("radio", { name: "Git を使わない" }).check()
  await button("決める").click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByText("Git を使わない", { exact: true })).toBeVisible()
  await button("確認を受ける").click()
  const review = page.getByRole("textbox", { name: "確認を受ける" })
  await expect(review).toHaveValue(/^Before reporting completion, use question-ask/)
  await button("Codex").click()
  await button("専用の文を書く").click()
  await expect(review).toHaveValue(/^Before reporting completion, use question-ask/)
  await button("保存").click()
  await expect(button("保存")).toBeDisabled()
  await button("専用の文を消して元に戻す").click()
  await button("保存").click()
  await expect(button("保存")).toBeDisabled()
  await button("チケットを受けた").click()
  const text = page.getByRole("textbox", { name: "チケットを受けた" })
  await text.fill("共通の手順")
  await expect(text).toHaveValue("共通の手順")
  await button("保存").click()
  await expect(button("保存")).toBeDisabled()
  await button("Codex").click()
  await expect(text).toHaveValue("共通の手順")
  await button("専用の文を書く").click()
  await text.fill("Codex の手順")
  await button("保存").click()
  await expect(button("保存")).toBeDisabled()
  await button("標準").click()
  await expect(text).toHaveValue("共通の手順")
  await button("Codex").click()
  await expect(text).toHaveValue("Codex の手順")
  await button("専用の文を消して元に戻す").click()
  await button("保存").click()
  await expect(text).toHaveValue("共通の手順")
  await expect
    .poll(() => storedRecords(page.request, "@matomezu/workflow:workflow"))
    .toMatchObject([{ id: project, git: "none", prompts: [{ scene: "receive", text: "共通の手順" }] }])
})

test("利用者がプロジェクトを作ると Git の選択が開き、キャンセルなら未設定", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  await page.getByRole("button", { name: "プロジェクトを作る", exact: true }).first().click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("textbox", { name: "プロジェクト名" }).fill("Test")
  await dialog.getByRole("button", { name: "作る", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Git の使い方" })).toBeVisible()
  await dialog.getByRole("button", { name: "キャンセル", exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(await storedRecords(page.request, "@matomezu/workflow:workflow")).toHaveLength(0)
})
