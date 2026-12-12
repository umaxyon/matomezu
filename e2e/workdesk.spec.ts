// 書庫の画面の作業机: ワークルームのフォルダの下に、今参加者がいるワークルームの作業机（鳥の顔）、その下にワーカーブックを映す。
// ワークルームのフォルダ（物を置かせないシステムフォルダ）では作るボタンの行を出さず、作業机とその下では作るボタンは出したまま押せない。ワーカーブックを開くと、ブックの画面に出る。ワーカーブックの設定には、ロックの鍵が無い
import { expect, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { onPaper } from "./helpers/paper"

test("参加者がいるワークルームの作業机の下に、AI が足したワーカーブックが映り、開ける。中では何も作れない", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  const added = await aiPerform(page, {
    action: "@matomezu/base:worker-page-add",
    args: { type: "@matomezu/drawing:drawing", title: "作業のメモ" },
  })
  expect(added, JSON.stringify(added)).toMatchObject({ ok: true })

  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "ワークルーム" }).dblclick()
  const rooms = page.getByRole("list", { name: "ワークルーム の中身" })
  await expect(rooms.getByRole("button", { name: "e2e" })).toBeVisible()
  await expect(rooms.locator("img")).toHaveCount(1)
  for (const name of ["ブック新規作成", "フォルダ新規作成", "ページ新規作成"])
    await expect(page.getByRole("button", { name })).toHaveCount(0)

  await rooms.getByRole("button", { name: "e2e" }).dblclick()
  const desk = page.getByRole("list", { name: "e2e の中身" })
  await expect(desk.getByRole("button")).toHaveCount(1)
  await desk.getByRole("button").click()
  // 押した行の「開く／分割で開く」の吹き出しが出るのを待って閉じる（出る前の dblclick は、遅れて出る吹き出しに焦点を取られる）
  await expect(page.getByRole("menuitem", { name: "分割で開く" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menuitem", { name: "分割で開く" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "ページ新規作成" })).toBeDisabled()
  await page.screenshot({ path: "test-results/workdesk-library.png" })
  await desk.getByRole("button").dblclick()
  await expect(page.getByText("作業のメモ").first()).toBeVisible()
  // ワークルーム自身のワーカーブックは、ノートのページ 2 枚から始まる。足したページを開く
  await page.getByRole("tab", { name: "作業のメモ" }).click()

  // ワーカーブックの設定には、ロックの鍵が無い
  const empty = await onPaper(page, 900, 600)
  await page.mouse.click(empty.x, empty.y, { button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "基本設定…" }).click()
  const dialog = page.getByRole("dialog", { name: "基本設定" })
  await dialog.getByRole("tab", { name: "ブック" }).click()
  await expect(dialog.getByText("e2e", { exact: true })).toBeVisible()
  await expect(dialog.getByRole("textbox", { name: "名前" })).toHaveCount(0)
  await expect(dialog.getByRole("button", { name: "ブックをロックする" })).toHaveCount(0)
})
