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
  return { button, project, board }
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
  await button("確定").click()
  await page.getByRole("alertdialog").getByRole("button", { name: "キャンセル" }).click()
  await expect(page.getByRole("radio", { name: "Git を使わない" })).toBeChecked()
  expect((await storedRecords(page.request, "@matomezu/workflow:workflow"))[0]).not.toHaveProperty("git")
  await button("確定").click()
  await page.getByRole("alertdialog").getByRole("button", { name: "確定" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByText("Git を使わない", { exact: true })).toBeVisible()
  await button("結果を報告して確認を受ける").click()
  const review = page.getByRole("textbox", { name: "結果を報告して確認を受ける" })
  await expect(review).toHaveValue(/^After verifying the work, ask with close-request-open/)
  await button("Codex").click()
  await button("専用の文を書く").click()
  await expect(review).toHaveValue(/^After verifying the work, ask with close-request-open/)
  await button("保存").click()
  await page.getByRole("alertdialog").getByRole("button", { name: "保存" }).click()
  await expect(button("保存")).toHaveCount(0)
  await button("結果を報告して確認を受ける").click()
  await button("Codex").click()
  await button("専用の文を消して元に戻す").click()
  await button("保存").click()
  await page.getByRole("alertdialog").getByRole("button", { name: "保存" }).click()
  await expect(button("保存")).toHaveCount(0)
  await button("チケットを受けた").click()
  const text = page.getByRole("textbox", { name: "チケットを受けた" })
  await text.fill("共通の手順")
  await expect(text).toHaveValue("共通の手順")
  await button("保存").click()
  await page.getByRole("alertdialog").getByRole("button", { name: "保存" }).click()
  await expect(button("保存")).toHaveCount(0)
  await button("チケットを受けた").click()
  await button("Codex").click()
  await expect(text).toHaveValue("共通の手順")
  await button("専用の文を書く").click()
  await text.fill("Codex の手順")
  await button("保存").click()
  await page.getByRole("alertdialog").getByRole("button", { name: "保存" }).click()
  await expect(button("保存")).toHaveCount(0)
  await button("チケットを受けた").click()
  await button("標準").click()
  await expect(text).toHaveValue("共通の手順")
  await button("Codex").click()
  await expect(text).toHaveValue("Codex の手順")
  await button("専用の文を消して元に戻す").click()
  await button("保存").click()
  await page.getByRole("alertdialog").getByRole("button", { name: "保存" }).click()
  await expect(button("保存")).toHaveCount(0)
  await button("チケットを受けた").click()
  await button("Codex").click()
  await expect(text).toHaveValue("共通の手順")
  await expect
    .poll(() => storedRecords(page.request, "@matomezu/workflow:workflow"))
    .toMatchObject([{ id: project, git: "none", prompts: [{ scene: "receive", text: "共通の手順" }] }])
})

async function createProjectWithGitDialog(page: Page) {
  await page.goto(CONTROL_CENTER_URL)
  await page.getByRole("button", { name: "プロジェクトを作る", exact: true }).first().click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("textbox", { name: "プロジェクト名" }).fill("Test")
  await dialog.getByRole("button", { name: "作る", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Git の使い方" })).toBeVisible()
  return dialog
}

test("プロジェクト作成時は Git の選択を一度の確定で保存する", async ({ page }) => {
  const dialog = await createProjectWithGitDialog(page)
  await dialog.getByRole("radio", { name: "Git を使わない" }).check()
  await dialog.getByRole("button", { name: "確定", exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(await storedRecords(page.request, "@matomezu/workflow:workflow")).toMatchObject([{ git: "none" }])
})

test("利用者がプロジェクトを作ると Git の選択が開き、キャンセルなら未設定", async ({ page }) => {
  const dialog = await createProjectWithGitDialog(page)
  await dialog.getByRole("button", { name: "キャンセル", exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const board = page.locator("[data-board]")
  await showStoryMap(board)
  await board.getByRole("button", { name: "ワークフロー", exact: true }).click()
  await expect(board.getByText("未設定", { exact: true })).toBeVisible()
  expect(await storedRecords(page.request, "@matomezu/workflow:workflow")).toMatchObject([
    { review: "both", prompts: [], off: [] },
  ])
})

// 左列のある通常幅と、左列を畳んだ状態で中身が 900px 以上・未満になる幅。
for (const width of [1600, 940, 820]) {
  test(`幅 ${width} のプロジェクト枠で共通の場面をシートの上に見せ、未保存の移動を確認する`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 })
    const { button, board } = await openWorkflow(page)
    const name = "ほかの AI に頼まれた"
    const card = button(name)
    const sheet = board.getByRole("region", { name })
    await card.click()
    await expect(sheet).toBeVisible()
    await expect
      .poll(async () => {
        const a = await card.boundingBox()
        const b = await sheet.boundingBox()
        const c = await board.boundingBox()
        return !!(a && b && c && a.y >= c.y && a.y + a.height <= b.y + 1 && b.y + b.height <= c.y + c.height + 1)
      })
      .toBe(true)
    const first = await button("チケットを受けた").boundingBox()
    const second = await button("利用者に尋ねる").boundingBox()
    expect(first?.x === second?.x).toBe(width === 820)
    await sheet.getByRole("textbox").fill("下書き")
    await board.getByRole("button", { name: "ストーリーマップ", exact: true }).click()
    await expect(sheet.getByText("変更を破棄しますか？")).toBeVisible()
    await sheet.getByRole("button", { name: "キャンセル" }).click()
    await expect(sheet.getByRole("textbox")).toHaveValue("下書き")
    await sheet.getByRole("button", { name: "閉じる" }).click()
    await sheet.getByRole("button", { name: "確定" }).click()
    await expect(sheet).toHaveCount(0)
    const toggle = board.getByRole("switch", { name })
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    await sheet.getByRole("button", { name: "保存" }).click()
    await page.getByRole("alertdialog").getByRole("button", { name: "保存" }).click()
    await expect(sheet).toHaveCount(0)
    await board.getByRole("button", { name: "プロジェクトボード", exact: true }).click()
    await expect(card).toHaveCount(0)
    await showStoryMap(board)
    await board.getByRole("button", { name: "ワークフロー", exact: true }).click()
    await expect(toggle).not.toBeChecked()
  })
}

test("作成時の Git の候補は保存せずそのプロジェクトの枠で開く", async ({ page }) => {
  const dialog = await createProjectWithGitDialog(page)
  await dialog.getByRole("button", { name: "ワークフローを見る" }).click()
  await expect(page.locator("[data-board]").getByText("未設定", { exact: true })).toBeVisible()
  expect(await storedRecords(page.request, "@matomezu/workflow:workflow")).toMatchObject([
    { review: "both", prompts: [], off: [] },
  ])
})

test("取り込み前後で確認する場合も、押した側のカードを選んだまま文を編集できる", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 })
  const { button, board } = await openWorkflow(page)
  const cards = button("確認を受ける")
  await cards.first().click()
  await expect(board.getByRole("radio", { name: "取り込む前とあと" })).toBeChecked()
  await expect(board.getByText(/取り込む前にクエスチョン/)).toBeVisible()
  await expect(button("実装、テスト")).toBeVisible()
  await expect(cards).toHaveCount(2)
  await cards.last().click()
  await expect(cards.last()).toHaveAttribute("aria-pressed", "true")
  await expect(cards.first()).toHaveAttribute("aria-pressed", "false")
  const text = board.getByRole("textbox", { name: "確認を受ける" })
  await text.fill("前後の確認")
  await cards.first().click()
  await expect(text).toHaveValue("前後の確認")
  await board.getByRole("radio", { name: "取り込んだあと" }).check()
  await expect(cards).toHaveCount(1)
  await expect(cards).toHaveAttribute("aria-pressed", "true")
  await expect(cards).toBeInViewport({ ratio: 1 })
})

test("二つ目のプロジェクトを Git の選択から開いても、最初の枠の下書きは残る", async ({ page }) => {
  const { button, board } = await openWorkflow(page)
  await button("チケットを受けた").click()
  const text = board.getByRole("textbox", { name: "チケットを受けた" })
  await text.fill("下書き")
  await button("プロジェクトを作る").first().click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("textbox", { name: "プロジェクト名" }).fill("Z")
  await dialog.getByRole("button", { name: "作る", exact: true }).click()
  await dialog.getByRole("button", { name: "ワークフローを見る" }).click()
  await expect(page.locator("[data-board]").getByText("未設定", { exact: true })).toHaveCount(2)
  await expect(text).toHaveValue("下書き")
})

test("取り込むと途中で止まったの場面で、matomezu が守る事を切り替えると、その場で保存される", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  const project = (await storedRecords<{ id: string }>(page.request, "@matomezu/taskboard:project"))[0]!.id
  const board = page.locator(`[data-board="${project}"]`)
  await showStoryMap(board)
  await boardEntered(board)
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  await board.getByRole("button", { name: "ワークフロー", exact: true }).click()
  await button("取り込む").click()
  const merge = page.getByRole("switch", { name: "取り込まれていないコミットが残っていたら、AI に知らせる" })
  await expect(merge).toHaveAttribute("aria-checked", "true")
  await merge.click()
  await expect(merge).toHaveAttribute("aria-checked", "false")
  await expect(button("保存")).toBeDisabled()
  await button("途中で止まった").click()
  await expect(merge).toHaveCount(0)
  const goOn = page.getByRole("switch", { name: "AI が途中で止まったら、続きを促す" })
  await goOn.click()
  await expect(goOn).toHaveAttribute("aria-checked", "false")
  await expect(page.getByRole("textbox", { name: "途中で止まった" })).toHaveCSS("opacity", "0.5")
  await expect
    .poll(() => storedRecords(page.request, "@matomezu/workflow:workflow"))
    .toMatchObject([{ id: project, guards: { mergeNudge: false, goOnNudge: false } }])
  if (process.env.M0736_SHOT) await page.screenshot({ path: process.env.M0736_SHOT })
  await button("参加した").click()
  const show = page.getByRole("switch", { name: "AI に画面を開かせず、郵便で場所を知らせる" })
  await expect(show).toHaveAttribute("aria-checked", "true")
  await show.click()
  await expect
    .poll(() => storedRecords(page.request, "@matomezu/workflow:workflow"))
    .toContainEqual(expect.objectContaining({ id: "common", guards: { showByMail: false } }))
})

test("PR の担当範囲でカードと確認時期が切り替わり、保存の取り消しで下書きを保つ", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 960 })
  const { button, board } = await openWorkflow(page)
  const confirm = page.getByRole("alertdialog")
  await button("変更").click()
  await page.getByRole("radio", { name: /GitHub/ }).check()
  await button("確定").click()
  await expect(confirm).toContainText("次に受けるチケット")
  await confirm.getByRole("button", { name: "確定" }).click()
  await expect(button("ブランチを作る")).toBeVisible()
  await expect(button("PR を出す")).toBeVisible()
  await expect(button("マージを確認する")).toBeVisible()
  await button("確認を受ける").first().click()
  await expect(board.getByRole("radio", { name: "マージ後", exact: true })).toBeVisible()
  await expect(board.getByRole("radio", { name: /push 前.*マージ後/ })).toBeChecked()
  await button("完了する").click()
  await board.getByRole("radio", { name: "PR を提出するまで" }).check()
  await expect(button("マージを確認する")).toHaveCount(0)
  await button("保存").click()
  await expect(confirm).toContainText("作業中のチケット")
  await confirm.getByRole("button", { name: "キャンセル" }).click()
  await expect(board.getByRole("radio", { name: "PR を提出するまで" })).toBeChecked()
  await button("保存").click()
  await confirm.getByRole("button", { name: "保存" }).click()
  await button("確認を受ける").last().click()
  await expect(board.getByRole("radio", { name: "PR 提出後", exact: true })).toBeVisible()
  await expect(board.getByRole("textbox")).toHaveValue(/PR submission/)
})

for (const move of [false, true]) {
  test(`守りの保存失敗は${move ? "移動しても元の場面だけに出る" : "同じ場面で押し直すと消える"}`, async ({ page }) => {
    const { button, board } = await openWorkflow(page)
    await button("取り込む").click()
    const merge = board.getByRole("switch", { name: "取り込まれていないコミットが残っていたら、AI に知らせる" })
    const problem = board.getByText("保存できませんでした", { exact: true })
    // 最初の保存だけ、場面を移れる間は結果を返すのを待たせ、知らない守りの名前で常駐に断らせる
    let release = () => {}
    const held = new Promise<void>(resolve => {
      release = resolve
    })
    await page.route("**/api/perform", async route => {
      const body = route.request().postData() ?? ""
      if (!body.includes("mergeNudge")) return route.continue()
      await held
      await route.continue({ postData: body.replace("mergeNudge", "unknownGuard") })
    })
    await merge.click()
    await expect(merge).toBeDisabled()
    if (move) await button("途中で止まった").click()
    release()
    if (move) {
      await expect(board.getByRole("switch", { name: "AI が途中で止まったら、続きを促す" })).toBeEnabled()
      await expect(problem).toHaveCount(0)
      await button("取り込む").click()
    }
    await expect(problem).toBeVisible()
    await page.unroute("**/api/perform")
    await merge.click()
    await expect(merge).toHaveAttribute("aria-checked", "false")
    await expect(problem).toHaveCount(0)
  })
}

test("保存の答えを待つ間は、ほかへ移るボタンを押せない見た目にし、済んだら押せる", async ({ page }) => {
  const { button, board } = await openWorkflow(page)
  await button("完了する").click()
  await board.getByRole("textbox").fill("済んだら報告する")
  await button("保存").click()
  let release = () => {}
  const held = new Promise<void>(resolve => {
    release = resolve
  })
  await page.route("**/api/perform", async route => {
    await held
    await route.continue()
  })
  await page.getByRole("alertdialog").getByRole("button", { name: "保存" }).click()
  const build = board.getByRole("button", { name: "実装、テスト", exact: true })
  const sheet = board.getByRole("region", { name: "完了する" })
  const others = [
    build,
    board.getByRole("switch", { name: "実装、テスト", exact: true }),
    button("変更"),
    button("設定を書き出す"),
    board.getByRole("button", { name: "プロジェクトボード", exact: true }),
    sheet.getByRole("button", { name: "閉じる" }),
    sheet.getByRole("button", { name: "Codex", exact: true }),
  ]
  for (const other of others) await expect(other).toBeDisabled()
  await expect(build).toHaveCSS("opacity", "0.4")
  release()
  await expect(sheet).toHaveCount(0)
  await build.click()
  await expect(board.getByRole("region", { name: "実装、テスト" })).toBeVisible()
  await button("変更").click()
  await expect(page.getByRole("dialog", { name: "Git の使い方" })).toBeVisible()
})

test("Git なしは結果報告と確認が一つ。郵便送信の表示は確認の有無で移動する", async ({ page }) => {
  const { button, board } = await openWorkflow(page)
  const save = async (name: string) => {
    await button(name).click()
    await page.getByRole("alertdialog").getByRole("button", { name }).click()
  }
  await button("確認を受ける").first().click()
  await expect(button("確認を受ける")).toHaveCount(2)
  const choose = async (name: RegExp) => {
    await button("変更").click()
    await page.getByRole("radio", { name }).check()
    await save("確定")
  }
  await choose(/Git を使わない/)
  const result = button("結果を報告して確認を受ける")
  await expect(result).toHaveCount(1)
  await expect(result).toContainText("郵便送信")
  await expect(button("利用者に尋ねる")).toContainText("郵便送信")
  await result.click()
  await expect(board.getByRole("radio")).toHaveCount(2)
  await expect(board.getByRole("radio", { name: "受ける", exact: true })).toBeChecked()
  await board
    .getByRole("region", { name: "結果を報告して確認を受ける" })
    .getByRole("button", { name: "閉じる" })
    .click()
  await choose(/GitHub/)
  await expect(button("確認を受ける")).toHaveCount(2)
  await choose(/Git を使わない/)
  await result.click()
  const stop = board.getByRole("switch", { name: "利用者の OK が無いまま、AI が完了にするのを止める" })
  const checks = board.getByRole("switch", { name: /AI に書き直させる/ })
  await expect(stop).not.toBeChecked()
  await expect(checks).toBeChecked()
  await stop.click()
  await checks.click()
  await expect(stop).toBeChecked()
  await expect(checks).not.toBeChecked()
  await board.getByRole("radio", { name: "受けない" }).check()
  await expect(stop).toBeDisabled()
  await expect(checks).toBeDisabled()
  await save("保存")
  await expect(result).not.toContainText("郵便送信")
  await expect(button("完了する")).toContainText("郵便送信")
  await button("完了する").click()
  await expect(board.getByRole("textbox")).toHaveValue(/ticket-complete/)
})

test("窓を読み直して場面を選び直すと指示の書きかけが戻り、破棄した文は戻らない", async ({ page }) => {
  const { button, board } = await openWorkflow(page)
  const name = "チケットを受けた"
  const text = board.getByRole("textbox", { name })
  await button(name).click()
  await text.fill("この場面の下書き")
  await page.reload()
  await boardEntered(board)
  if (!(await button(name).isVisible())) {
    await showStoryMap(board)
    await board.getByRole("button", { name: "ワークフロー", exact: true }).click()
  }
  await button(name).click()
  await expect(text).toHaveValue("この場面の下書き")
  expect(await storedRecords(page.request, "@matomezu/workflow:workflow")).toMatchObject([
    { review: "both", prompts: [], off: [] },
  ])
  const sheet = board.getByRole("region", { name })
  await sheet.getByRole("button", { name: "閉じる" }).click()
  await sheet.getByRole("button", { name: "確定" }).click()
  await button(name).click()
  await expect(text).not.toHaveValue("この場面の下書き")
})

test("設定の書き出しと取り込み。版と Git の違いを確認し、確定まで保存しない", async ({ page }) => {
  const { button, project } = await openWorkflow(page)
  const dialog = page.getByRole("dialog")
  await button("設定を書き出す").click()
  const downloaded = page.waitForEvent("download")
  await dialog.getByRole("button", { name: "書き出す", exact: true }).click()
  const download = await downloaded
  expect(download.suggestedFilename()).toBe("workflow.json")
  const text = await (await import("node:fs/promises")).readFile(await download.path(), "utf8")
  expect(text).not.toContain(project)
  const file = JSON.parse(text)
  expect(file.scope).toBe("project")
  file.version++
  file.scenes.push("extra")
  file.settings.git = "pr"
  file.settings.review = "never"
  file.settings.prompts = [
    { scene: "build", text: "<b>取り込む前に報告</b>" },
    { scene: "extra", text: "対象外" },
  ]
  const pick = async () => {
    await button("設定を取り込む").click()
    await dialog
      .locator('input[type="file"]')
      .setInputFiles({ name: "team.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) })
    await expect(dialog.getByText("extra", { exact: true })).toBeVisible()
    await button("一致する部分を比較する").click()
  }
  await pick()
  await button("比較する").click()
  await expect(dialog).toContainText("<b>取り込む前に報告</b>")
  await expect(dialog).not.toContainText("対象外")
  await expect(dialog).not.toContainText("受けない")
  await dialog.getByRole("button", { name: "キャンセル" }).click()
  const stored = () => storedRecords(page.request, "@matomezu/workflow:workflow")
  expect(await stored()).toMatchObject([{ review: "both", prompts: [], off: [] }])
  await pick()
  await dialog.getByRole("radio", { name: /配布元の Git/ }).check()
  await button("比較する").click()
  await expect(dialog).toContainText("受けない")
  await button("一致する部分だけ取り込む").click()
  await expect(dialog).toHaveCount(0)
  await expect
    .poll(stored)
    .toMatchObject([{ id: project, git: "pr", review: "never", source: "file", prompts: [file.settings.prompts[0]] }])
  await expect(page.getByText(/最後の取り込み/)).toBeVisible()
})

test("600 字を超える文も切らずに貼れ、最大文字数と超過数を出して保存を止める", async ({ page }) => {
  const { button, board, project } = await openWorkflow(page)
  await button("取り込む").click()
  const sheet = board.getByRole("region", { name: "取り込む" })
  const input = sheet.getByRole("textbox", { name: "取り込む" })
  const save = sheet.getByRole("button", { name: "保存", exact: true })
  await expect(sheet).toContainText("/ 600 字")

  const over = "a".repeat(612)
  await input.fill(over)
  await expect(input).toHaveValue(over)
  await expect(input).toBeEditable()
  await expect(input).toHaveAttribute("aria-invalid", "true")
  await expect(sheet).toContainText("612 / 600 字・12 字超えています")
  await expect(save).toBeDisabled()

  const exact = "b".repeat(600)
  await input.fill(exact)
  await expect(input).toHaveAttribute("aria-invalid", "false")
  await expect(sheet).toContainText("600 / 600 字")
  await expect(sheet).not.toContainText("超えています")
  await expect(save).toBeEnabled()
  await save.click()
  await page.getByRole("alertdialog").getByRole("button", { name: "保存" }).click()
  await expect(sheet).toHaveCount(0)
  await expect
    .poll(() => storedRecords(page.request, "@matomezu/workflow:workflow"))
    .toMatchObject([{ id: project, prompts: [{ scene: "deliver", text: exact }] }])
})
