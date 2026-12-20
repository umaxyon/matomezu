// 同梱プラグイン: 設定画面の「プラグイン」の小見出し「同梱プラグイン」の下に、まだ入れていない物が並ぶ。［インストール…］から、
// いつものインストールの確かめを通って無効で入り、入れた物の行に移る（小見出しからは消える）。アンインストールすると小見出しに戻る
import { expect, test } from "./fixtures"
import { untilReloaded } from "./helpers/reload"
import { openSettings, settingsDialog } from "./helpers/settings"

test("同梱プラグインを設定画面から入れると、確かめを通って無効で入り、アンインストールすると小見出しに戻る", async ({
  page,
}) => {
  await page.goto("/")
  await openSettings(page)
  const dialog = settingsDialog(page)
  await dialog.getByRole("tab", { name: "プラグイン" }).click()
  const panel = dialog.getByRole("tabpanel", { name: "プラグイン" })
  await expect(panel.getByText("同梱プラグイン", { exact: true })).toBeVisible()
  await expect(panel.getByRole("switch", { name: /ミニゲームパック/ })).toHaveCount(0)
  await panel.getByRole("button", { name: "インストール…", exact: true }).click()
  const ask = page.getByRole("dialog").filter({ hasText: /「ミニゲームパック [0-9.]+」をインストールしますか/ })
  await expect(ask.getByText("インストール元: matomezu本体に同梱で配布されているプラグイン")).toBeVisible()
  await untilReloaded(page, () => ask.getByRole("button", { name: "インストール", exact: true }).click())

  await openSettings(page)
  await dialog.getByRole("tab", { name: "プラグイン" }).click()
  const row = panel.getByRole("switch", { name: /ミニゲームパック/ })
  await expect(row).not.toBeChecked()
  await expect(panel.getByText("同梱プラグイン", { exact: true })).toHaveCount(0)

  await panel.getByRole("button", { name: "アンインストール", exact: true }).click()
  await untilReloaded(page, () =>
    page
      .getByRole("dialog")
      .filter({ hasText: "をアンインストールしますか" })
      .getByRole("button", { name: "アンインストールする" })
      .click(),
  )
  await openSettings(page)
  await dialog.getByRole("tab", { name: "プラグイン" }).click()
  await expect(panel.getByText("同梱プラグイン", { exact: true })).toBeVisible()
})
