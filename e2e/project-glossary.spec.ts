// プロジェクト用語集: プロジェクトを作ると Off（隠しページ）で生まれ、プロジェクト設定の全般のタブの「プロジェクト用語集を使う」を On にすると（すぐ書く）、
// 書庫のプロジェクト情報のそのプロジェクトのブックに出る。用語の行は足すボタンと行ごとの ✎ のダイアログで足す・直す・消し、使わない言葉は見出しの右の 1 つの ✎ で一覧をまとめて直す。
// 題の行のスイッチで Off にすると消え、隣のページが開く。ビジターの窓にも見える
import { expect, type Page, test } from "./fixtures"
import { aiPerform, userPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { storedRecords } from "./helpers/stored"
import { CONTROL_CENTER_URL } from "./helpers/url"

type Project = { id: string; name: string }
// ページの名前は作ったときの言葉で付く（AI が作ったプロジェクトは英語）
const GLOSSARY_TAB = /^(プロジェクト用語集|Project glossary)$/
const ADMIN_NOTE_TAB = /^(管理者ノート|Administrator's note)$/
const PROJECT = "@matomezu/taskboard:project"

// プロジェクトを 1 つ作り、その id と名前
async function newProject(page: Page): Promise<Project> {
  await page.goto(CONTROL_CENTER_URL)
  expect((await aiPerform(page, { action: "@matomezu/taskboard:project-add", args: {} })).ok).toBe(true)
  return (await storedRecords<Project>(page.request, PROJECT))[0]!
}

// 書庫の画面で、プロジェクト情報のフォルダの中身を開く
async function openProjectInfo(page: Page) {
  await page.goto("/")
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "プロジェクト情報" }).dblclick()
  return page.getByRole("list", { name: "プロジェクト情報 の中身" })
}

test("設定で On にすると書庫に出て、行と使わない言葉を足す・直す・消せ、題の行で Off にすると消えて隣のページを開く", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const project = await newProject(page)
  const board = page.locator(`[data-board="${project.id}"]`)
  await board.getByRole("button", { name: "プロジェクト設定" }).click()
  const dialog = page.getByRole("dialog", { name: "プロジェクト設定" })
  const toggle = dialog.getByRole("switch", { name: "プロジェクト用語集を使う" })
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect(toggle).toBeChecked()
  // すぐ書くので、キャンセルしても On のまま
  await dialog.getByRole("button", { name: "キャンセル" }).click()
  await board.getByRole("button", { name: "プロジェクト設定" }).click()
  await expect(
    page.getByRole("dialog", { name: "プロジェクト設定" }).getByRole("switch", { name: "プロジェクト用語集を使う" }),
  ).toBeChecked()
  await page.getByRole("dialog", { name: "プロジェクト設定" }).getByRole("button", { name: "キャンセル" }).click()

  const info = await openProjectInfo(page)
  await info.getByRole("button", { name: project.name }).dblclick()
  await page.getByRole("tab", { name: GLOSSARY_TAB }).click()
  await expect(page.getByText("まだ用語がありません")).toBeVisible()

  // 用語を足す（分類あり・なし）
  const addTerm = async (term: string, meaning: string, category: string) => {
    await page.getByRole("button", { name: "＋ 用語を足す" }).click()
    const d = page.getByRole("dialog", { name: "用語を足す" })
    await d.getByRole("textbox", { name: "用語" }).fill(term)
    await d.getByRole("textbox", { name: "意味" }).fill(meaning)
    await d.getByRole("combobox", { name: "分類" }).fill(category)
    await d.getByRole("button", { name: "保存" }).click()
    await expect(d).toHaveCount(0)
  }
  await addTerm("用語提案", "AI が言葉を足す頼み", "ブックの中身")
  await addTerm("スクリーン", "窓が見せる画面 1 枚", "")
  const rows = page.getByRole("row")
  await expect(rows.filter({ hasText: "用語提案" })).toContainText("AI が言葉を足す頼み")
  await expect(page.getByRole("heading", { name: "ブックの中身" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "分類なし" })).toBeVisible()

  // ✎ で直す・消す
  await rows.filter({ hasText: "用語提案" }).getByRole("button", { name: "用語を直す" }).click()
  const edit = page.getByRole("dialog", { name: "用語を直す" })
  await edit.getByRole("textbox", { name: "意味" }).fill("直した意味")
  await edit.getByRole("button", { name: "保存" }).click()
  await expect(rows.filter({ hasText: "用語提案" })).toContainText("直した意味")
  await rows.filter({ hasText: "スクリーン" }).getByRole("button", { name: "用語を直す" }).click()
  await page.getByRole("dialog", { name: "用語を直す" }).getByRole("button", { name: "消す" }).click()
  await expect(rows.filter({ hasText: "スクリーン" })).toHaveCount(0)

  // 使わない言葉は、見出しの右の 1 つの ✎ で一覧をまとめて直す
  await page.getByRole("button", { name: "使わない言葉を直す" }).click()
  const banned = page.getByRole("dialog", { name: "使わない言葉を直す" })
  await banned.getByRole("button", { name: "＋ 語を足す" }).click()
  await banned.getByRole("textbox", { name: "語" }).fill("口")
  await banned.getByRole("textbox", { name: "代わり" }).fill("フィールド")
  await banned.getByRole("button", { name: "＋ 語を足す" }).click()
  await banned.getByRole("textbox", { name: "語" }).nth(1).fill("核")
  await banned.getByRole("button", { name: "保存" }).click()
  await expect(banned).toHaveCount(0)
  await expect(page.getByText("口（フィールド）核")).toBeVisible()
  await page.getByRole("button", { name: "使わない言葉を直す" }).click()
  await banned.getByRole("button", { name: "消す" }).nth(1).click()
  await banned.getByRole("button", { name: "保存" }).click()
  await expect(page.getByText("口（フィールド）", { exact: true })).toBeVisible()
  await expect(page.getByText("核", { exact: true })).toHaveCount(0)
  await page.screenshot({ path: "test-results/project-glossary.png" })

  // 題の行のスイッチで Off にすると、ページが消えて隣のページ（管理者ノート）を開く
  await page.getByRole("switch", { name: "プロジェクト用語集" }).click()
  await expect(page.getByRole("tab", { name: GLOSSARY_TAB })).toHaveCount(0)
  await expect(page.getByRole("tab", { name: ADMIN_NOTE_TAB, selected: true })).toBeVisible()
})

test("On の用語集は、ビジターの窓の書庫のプロジェクト情報からも見える", async ({ page, newVisitorPage }) => {
  const project = await newProject(page)
  const on = await userPerform(page, "@matomezu/project-glossary:glossary-switch", { project: project.id, state: "on" })
  expect(on.ok, JSON.stringify(on)).toBe(true)
  const v = await newVisitorPage()
  const info = await openProjectInfo(v)
  await info.getByRole("button", { name: project.name }).dblclick()
  await v.getByRole("tab", { name: GLOSSARY_TAB }).click()
  await expect(v.getByText("まだ用語がありません")).toBeVisible()
  // 書く物は出さない
  await expect(v.getByRole("button", { name: "＋ 用語を足す" })).toHaveCount(0)
  await expect(v.getByRole("button", { name: "使わない言葉を直す" })).toHaveCount(0)
  await expect(v.getByRole("switch", { name: "プロジェクト用語集" })).toHaveCount(0)
})
