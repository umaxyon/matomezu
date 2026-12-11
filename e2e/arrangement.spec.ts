// 設定画面のパーツポジション: ［変更する］を入れると区画が出る（変えた物があれば入で開く）。フッタメニューの物を隠す・出す・既定に戻す。隠させない物にはチェックが無い
import { expect, test } from "./fixtures"
import { backToBook, openSettings, settingsDialog } from "./helpers/settings"
import { fromMenu } from "./helpers/stage-menu"
import { openFirstBook } from "./helpers/url"

test("パーツポジションは、変えた物が無ければ［変更する］が切で区画を隠して開き、入れると出る。チェックを外すとフッタメニューから消え、行は残ってチェックを入れれば戻る。既定に戻すと差分が消える", async ({
  page,
}) => {
  await openFirstBook(page)
  const undo = page.getByRole("button", { name: "元に戻す" })
  await fromMenu(page, "元に戻す")
  await openSettings(page)
  const dialog = settingsDialog(page)
  await dialog.getByRole("tab", { name: "パーツポジション" }).click()
  const history = dialog.getByRole("region", { name: "フッタメニュー: 履歴" })
  const editing = dialog.getByRole("switch", { name: "変更する" })
  await expect(editing).toHaveAttribute("aria-checked", "false")
  await expect(history).toHaveCount(0)
  await editing.click()
  const show = history.getByRole("checkbox", { name: "元に戻す・やり直すを出す" })
  await show.uncheck()
  await expect(history.getByRole("listitem").filter({ hasText: "元に戻す・やり直す" })).toContainText("（隠した）")
  // 設定へ行く道のステージメニューのボタンは隠させない
  const basics = dialog.getByRole("region", { name: "フッタメニュー: 基本" })
  await expect(basics.getByRole("listitem").filter({ hasText: "ステージメニュー" })).toContainText("（隠せない）")
  await expect(basics.getByRole("listitem").filter({ hasText: "ステージメニュー" }).getByRole("checkbox")).toHaveCount(
    0,
  )
  await dialog.getByRole("button", { name: "閉じる", exact: true }).click()
  await backToBook(page)
  // フッタメニューを上げても、元に戻すは無い
  await fromMenu(page, "コントロールセンター")
  await expect(undo).toHaveCount(0)

  await openSettings(page)
  await dialog.getByRole("tab", { name: "パーツポジション" }).click()
  // 変えた物があるので入で開く
  await expect(editing).toHaveAttribute("aria-checked", "true")
  await show.check()
  await dialog.getByRole("button", { name: "閉じる", exact: true }).click()
  await backToBook(page)
  await fromMenu(page, "元に戻す")

  await openSettings(page)
  await dialog.getByRole("tab", { name: "パーツポジション" }).click()
  const reset = history.getByRole("button", { name: "既定に戻す" })
  await expect(reset).toBeEnabled()
  await reset.click()
  await expect(reset).toBeDisabled()
})
