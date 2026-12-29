import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "../fixtures"
import { untilReloaded } from "../helpers/reload"
import { openSettings, settingsDialog } from "../helpers/settings"
import { openFirstBook } from "../helpers/url"

// 設定画面の追加プラグインの行の問題: 立つときに読めずに外した追加プラグインは、押せないスイッチの行に訳の短い文を出し、
// そのプラグインのタイプのページが読めない物のフォルダにあれば、数と［開く］を出す

// 立つときに読めない追加プラグイン ex17 のフォルダ（matomezu.json の版が形に合わない。一時のフォルダに作る）
const temp = mkdtempSync(join(tmpdir(), "matomezu-e2e-"))
const broken = join(temp, "ex17")
// このファイルは、テストを集めるプロセスとワーカーのどれもが読むので、作ったプロセスが終わるときに消す
process.on("exit", () => rmSync(temp, { recursive: true, force: true }))
mkdirSync(broken)
writeFileSync(
  join(broken, "matomezu.json"),
  JSON.stringify({ id: "ex17", version: "one", engine: "index.ts", ui: "ui.tsx" }),
)

// 設定の「プラグイン」の 1 行（スイッチと、名前の label・ボタン・問題の行を並べる箱）
const PLUGIN_ROW = "div:has(> button[role=switch])"

const page = (id: string, type: string) => ({
  kind: "page",
  id,
  type,
  title: id,
  paper: "@matomezu/base:a4",
  orientation: "landscape",
  items: [],
})
test.use({
  // ex14 は ex9 を依存先に書くが、ex9 は入れない
  hostArgs: ["--plugin", "test/added-plugins/ex2", "--plugin", broken, "--plugin", "test/added-plugins/ex14"],
  books: [{ id: "book-1", title: "ブック", lineup: [page("flow-p1", "ex2:flow"), page("stamp-p1", "ex17:board")] }],
})

test("立つときに外した追加プラグインは、押せないスイッチの行に外した訳と、読めない物のフォルダにあるページの数を出し、［開く］で読めない物のフォルダを開く", async ({
  page: window,
}) => {
  await openFirstBook(window)
  await openSettings(window)
  const dialog = settingsDialog(window)
  await dialog.getByRole("tab", { name: "プラグイン" }).click()
  const row = dialog.locator(PLUGIN_ROW, { has: window.getByText("ex17", { exact: true }) })
  await expect(row.getByRole("switch")).toBeDisabled()
  await expect(row).toContainText("⚠ 起動のときに読めなかったので外しました")
  await expect(row).toContainText("⚠ このプラグインのページ 1 枚が読めない物のフォルダにあります")
  // 動いている ex2 の行には問題が出ない
  await expect(dialog.locator(PLUGIN_ROW, { hasText: "ex2" })).not.toContainText("⚠")
  await row.getByRole("button", { name: "開く" }).click()
  await expect(settingsDialog(window)).toBeHidden()
  await expect(window.getByText("stamp-p1")).toBeVisible()
})

test("読めない物のフォルダの帯は、外したプラグインの物を「動いていません」と出し、［設定で見る］で設定をその行だけに絞って開く", async ({
  page: window,
}) => {
  await openFirstBook(window)
  await openSettings(window)
  const dialog = settingsDialog(window)
  await dialog.getByRole("tab", { name: "プラグイン" }).click()
  await dialog
    .locator(PLUGIN_ROW, { has: window.getByText("ex17", { exact: true }) })
    .getByRole("button", { name: "開く" })
    .click()
  await expect(dialog).toBeHidden()
  const guide = window.getByRole("listitem").filter({ hasText: "プラグイン「ex17」が動いていません（1 件）" })
  await expect(guide).toBeVisible()
  await guide.getByRole("button", { name: "設定で見る" }).click()
  await expect(dialog.getByText("「ex17」だけを出しています")).toBeVisible()
  await expect(dialog.locator(PLUGIN_ROW)).toHaveCount(1)
  await expect(dialog.locator(PLUGIN_ROW)).toContainText("ex17")
  await dialog.getByRole("button", { name: "すべて見る" }).click()
  await expect(dialog.locator(PLUGIN_ROW, { hasText: "ex2" })).toBeVisible()
})

test("依存先が入っていない追加プラグインは、スイッチを入れると、動いていない訳を行に出す", async ({ page: window }) => {
  await openFirstBook(window)
  await openSettings(window)
  const dialog = settingsDialog(window)
  await dialog.getByRole("tab", { name: "プラグイン" }).click()
  const row = dialog.locator(PLUGIN_ROW, { hasText: "ex14" })
  await expect(row).not.toContainText("⚠")
  // 有効の設定が変わると、ホストがエンジンを組み直し、窓は読み直す（設定のダイアログは閉じる）ので、読み直しが済むまで待ってから開き直して見る
  await untilReloaded(window, async () => {
    await row.getByRole("switch").click()
    await window
      .getByRole("dialog")
      .filter({ hasText: "を有効にしますか" })
      .getByRole("button", { name: "有効にする" })
      .click()
  })
  await expect(dialog).toBeHidden()
  await openSettings(window)
  await settingsDialog(window).getByRole("tab", { name: "プラグイン" }).click()
  await expect(settingsDialog(window).locator(PLUGIN_ROW, { hasText: "ex14" })).toContainText(
    "⚠ 動いていません: 依存先の ex9 が入っていません",
  )
})
