import { expect, type Page, test } from "./fixtures"
import { cellAt, dataDialog, setColumns, typeCells } from "./helpers/data-grid"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { items } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

// グラフの動きで棒や点の大きさが変わる間に測らないよう、OS の動きを減らす設定で開く（動きを確かめるテストは除く）
test.use({ reducedMotion: "reduce" })

// データを紙の (120, 120) に置き、置いたデータを返す
async function addData(page: Page) {
  await pickFooterMenuTool(page, "データ")
  const paper = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  await page.mouse.click(paper.x + 120, paper.y + 120)
  const placed = items(page).filter({ has: page.locator("[data-empty]") })
  await expect(placed).toHaveCount(1)
  return page.locator(`[data-item="${await placed.getAttribute("data-item")}"]`)
}

test("データを置くと点線の枠に No Data と出る。編集のダイアログで列を決めて打ち、確定すると表になり、表が全部見える大きさに広がる", async ({
  page,
}) => {
  await openFirstBook(page)
  const data = await addData(page)
  await expect(data).toHaveText("No Data")
  const before = (await data.boundingBox())!
  await data.dblclick()
  const dialog = dataDialog(page)
  // 列が無い間は行を足せない
  await expect(dialog.getByRole("button", { name: "＋ 行を足す" })).toHaveCount(0)
  await setColumns(page, dialog, [
    ["月", "text"],
    ["売上", "number"],
  ])
  // 型は列の名前の上に出る
  await expect(dialog.locator("thead th")).toHaveText(["", "文字月", "数売上"])
  await typeCells(page, dialog, [
    ["1月", "12"],
    ["2月", "たくさん"],
  ])
  // 数の列に数でない文字を書くと、そのセルが赤くなり確定を押せない
  await expect(cellAt(dialog, 1, 1)).toHaveAttribute("aria-invalid", "true")
  await expect(dialog.getByRole("button", { name: "確定" })).toBeDisabled()
  // 数として読めないセルがあるので、月の列は数にできない
  await dialog.getByRole("button", { name: "列の設定…" }).click()
  const modal = page.getByRole("dialog", { name: "列の設定" })
  await modal.getByLabel("列の型").nth(0).selectOption("number")
  await modal.getByRole("button", { name: "確定" }).click()
  await expect(modal.getByRole("alert")).toHaveText("数でないセルがあります")
  await modal.getByRole("button", { name: "キャンセル" }).click()
  // 選んだセルで打つと上書きで入る。桁区切りのカンマは数と読む
  await cellAt(dialog, 1, 1).click()
  await page.keyboard.type("1,030")
  await page.keyboard.press("ArrowUp")
  await expect(cellAt(dialog, 1, 1)).toHaveAttribute("aria-invalid", "false")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  await expect(data.locator("th")).toHaveText(["月", "売上"])
  await expect(data.locator("td")).toHaveText(["1月", "12", "2月", "1030"])
  const after = (await data.boundingBox())!
  expect(after.height).toBeGreaterThan(0)
  expect(after.width).not.toBe(before.width)
  // 表の中身は枠に収まり、スクロールバーは出ない
  const frame = data.locator("table").locator("..")
  expect(await frame.evaluate(e => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight)).toBe(true)
  // もう一度開くと今の表が出て、列を全部消して確定すると No Data に戻る
  await data.dblclick()
  await expect(cellAt(dialog, 1, 1)).toHaveText("1030")
  await setColumns(page, dialog, [])
  await expect(dialog.locator("tbody tr")).toHaveCount(0)
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(data).toHaveText("No Data")
})

test("格子は表計算のように打てる: 矢印・Enter・Tab で動き、F2 で入って Escape で戻し、Delete で消し、タブ区切りの文字を貼れる。行番号の右クリックで行を足し消しでき、書き換えたあとの Escape は閉じる前に確かめる", async ({
  page,
}) => {
  await openFirstBook(page)
  const data = await addData(page)
  await data.dblclick()
  const dialog = dataDialog(page)
  await setColumns(page, dialog, [
    ["名前", "text"],
    ["数", "number"],
    ["点", "number"],
  ])
  // 足した行の数のセルは、空を 0 にする列では 0 で始まる
  await expect(dialog.locator("tbody td")).toHaveText(["", "0", "0"])
  // 貼り付け: 選んだセルから右下へ、下にはみ出す行は足す（読み方の細かな場合は draft-grid.test.ts）
  await cellAt(dialog, 0, 1).click()
  const input = dialog.getByLabel("データのセル")
  await input.evaluate(el => {
    const clip = new DataTransfer()
    clip.setData("text/plain", "1\t2\n3\t4")
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: clip, bubbles: true, cancelable: true }))
  })
  await expect(dialog.locator("tbody tr")).toHaveCount(2)
  await expect(dialog.locator("tbody td")).toHaveText(["", "1", "2", "", "3", "4"])
  // 矢印で動き、選んだセルで打つと上書き。Enter で決めて下へ、最後の行では行を足す
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.type("a")
  await page.keyboard.press("Enter")
  await page.keyboard.type("b")
  await page.keyboard.press("Enter")
  await expect(dialog.locator("tbody tr")).toHaveCount(3)
  await expect(cellAt(dialog, 0, 0)).toHaveText("a")
  await expect(cellAt(dialog, 1, 0)).toHaveText("b")
  // F2 で入ると今の文字の末尾に書け、矢印は文字の中を動く。Escape で入る前に戻す（ダイアログは閉じない）
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("F2")
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.type("z")
  await expect(input).toHaveValue("zb")
  await page.keyboard.press("Escape")
  await expect(cellAt(dialog, 1, 0)).toHaveText("b")
  await expect(dialog).toBeVisible()
  // Delete で中を消す。空を 0 にしない列にすると、空のセルは赤くなる
  await page.keyboard.press("Tab")
  await page.keyboard.press("Delete")
  await expect(cellAt(dialog, 1, 1)).toHaveText("")
  await expect(cellAt(dialog, 1, 1)).toHaveAttribute("aria-invalid", "false")
  await dialog.getByRole("button", { name: "列の設定…" }).click()
  const modal = page.getByRole("dialog", { name: "列の設定" })
  await modal.getByRole("checkbox", { name: "空を 0 にする" }).first().uncheck()
  await modal.getByRole("button", { name: "確定" }).click()
  await expect(cellAt(dialog, 1, 1)).toHaveAttribute("aria-invalid", "true")
  await expect(dialog.getByRole("button", { name: "確定" })).toBeDisabled()
  // 行番号の右クリックのメニューで、上に行を足す・行を消す（ダイアログは閉じない）
  await dialog.locator('th[data-row="0"]').click({ button: "right" })
  await page.getByRole("menuitem", { name: "上に行を足す" }).click()
  await expect(dialog.locator("tbody tr")).toHaveCount(4)
  await expect(cellAt(dialog, 1, 0)).toHaveText("a")
  await dialog.locator('th[data-row="2"]').click({ button: "right" })
  await page.getByRole("menuitem", { name: "行を消す" }).click()
  await expect(dialog.locator("tbody tr")).toHaveCount(3)
  await expect(dialog.locator("tbody td")).toHaveText(["", "", "0", "a", "1", "2", "", "0", "0"])
  // 書き換えたあとに、選んだセルで Escape を押すと、捨てて閉じるかを確かめる
  await cellAt(dialog, 0, 0).click()
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "続ける" }).click()
  await expect(dialog).toBeVisible()
  await cellAt(dialog, 0, 0).click()
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "捨てる" }).click()
  await expect(dialog).toBeHidden()
  await expect(data).toHaveText("No Data")
})

test("列の設定で、つまみを上下にドラッグして列の順を入れ替えられ、列の名前のダブルクリックでも開く。空を 0 にしない列はブックに残る", async ({
  page,
}) => {
  await openFirstBook(page)
  const data = await addData(page)
  await data.dblclick()
  const dialog = dataDialog(page)
  await setColumns(page, dialog, [
    ["月", "text"],
    ["売上", "number"],
    ["目標", "number"],
  ])
  await typeCells(page, dialog, [["1月", "12", "15"]])
  await dialog.locator("thead th").nth(3).dblclick()
  const modal = page.getByRole("dialog", { name: "列の設定" })
  // 目標の行のつまみを、売上の行の上へ。掴んだ行の写しがポインタに付き、ダイアログの上に見える
  const rows = modal.locator("li")
  const at = (await rows.nth(2).locator("[aria-hidden]").first().boundingBox())!
  const to = (await rows.nth(1).boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.down()
  await page.mouse.move(at.x + at.width / 2, to.y + to.height / 3, { steps: 8 })
  await expect(page.locator("[data-drag-ghost]")).toHaveText("目標")
  await expect(page.locator("[data-drag-ghost]")).toBeVisible()
  await expect(rows.nth(1)).toHaveAttribute("data-drop", "before")
  await page.mouse.up()
  const names = modal.getByLabel("列の名前")
  for (const [i, name] of ["月", "目標", "売上"].entries()) await expect(names.nth(i)).toHaveValue(name)
  // 文字の列の印は出ない（並びは 目標・売上）
  await modal.getByRole("checkbox", { name: "空を 0 にする" }).nth(0).uncheck()
  await modal.getByRole("button", { name: "確定" }).click()
  await expect(dialog.locator("tbody td")).toHaveText(["1月", "15", "12"])
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(data.locator("th")).toHaveText(["月", "目標", "売上"])
  // 開き直すと、空を 0 にしない列のまま
  await data.dblclick()
  await dialog.getByRole("button", { name: "列の設定…" }).click()
  const zero = modal.getByRole("checkbox", { name: "空を 0 にする" })
  await expect(zero.nth(0)).not.toBeChecked()
  await expect(zero.nth(1)).toBeChecked()
})

// 編集のダイアログで、月（文字）と売上・目標（数）の表を入れる
async function fillMonths(page: Page, data: ReturnType<Page["locator"]>) {
  await data.dblclick()
  const dialog = dataDialog(page)
  await setColumns(page, dialog, [
    ["月", "text"],
    ["売上", "number"],
    ["目標", "number"],
  ])
  await typeCells(page, dialog, [
    ["1月", "12", "15"],
    ["2月", "30", "20"],
    ["3月", "22", "25"],
  ])
  return dialog
}

test("見た目を棒にすると横軸と値が既定で選ばれ、棒グラフになる。値を 2 つにすると凡例が出て、棒にポインタを乗せると値の吹き出しが出る。円・散布図・横向きの棒にも切り替えられる", async ({
  page,
}) => {
  await openFirstBook(page)
  const data = await addData(page)
  const dialog = await fillMonths(page, data)
  await dialog.getByLabel("見た目").selectOption("bar")
  await expect(dialog.getByLabel("横軸")).toHaveValue("0")
  await expect(dialog.getByRole("checkbox", { name: "売上" })).toBeChecked()
  await dialog.getByRole("checkbox", { name: "目標" }).check()
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  const chart = data.getByRole("img", { name: "棒グラフ" })
  await expect(chart.locator("[data-bar]")).toHaveCount(6)
  await expect(chart.locator("[data-legend] text")).toHaveText(["売上", "目標"])
  await expect(chart.locator("[data-categories] text")).toHaveText(["1月", "2月", "3月"])
  await chart.locator("[data-bar]").nth(2).hover()
  const tip = data.getByRole("tooltip")
  await expect(tip).toContainText("2月")
  await expect(tip).toContainText("30")
  // 円: 値は 1 つ目の売上
  await data.dblclick()
  await dialog.getByLabel("見た目").selectOption("pie")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(data.getByRole("img", { name: "円グラフ" }).locator("[data-slice]")).toHaveCount(3)
  // 散布図: Y は円の値（売上）のままで、X は文字の月から、Y でない数の列（目標）に選び直す
  await data.dblclick()
  await dialog.getByLabel("見た目").selectOption("scatter")
  await expect(dialog.getByLabel("X", { exact: true })).toHaveValue("2")
  await expect(dialog.getByLabel("Y", { exact: true })).toHaveValue("1")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(data.getByRole("img", { name: "散布図" }).locator("[data-dot]")).toHaveCount(3)
  // 横向きの棒（横軸を月に戻す）
  await data.dblclick()
  await dialog.getByLabel("見た目").selectOption("bar")
  await dialog.getByLabel("横軸").selectOption({ label: "月" })
  await dialog.getByLabel("向き").selectOption("horizontal")
  await dialog.getByRole("button", { name: "確定" }).click()
  const bars = data.getByRole("img", { name: "棒グラフ" }).locator("[data-bar]")
  await expect(bars).toHaveCount(3)
  const first = (await bars.first().boundingBox())!
  expect(first.width).toBeGreaterThan(first.height)
})

test("表の列を消したり文字の列にしたりすると、その列の値の軸が外れ、値が無ければ確定を押せない", async ({ page }) => {
  await openFirstBook(page)
  const data = await addData(page)
  const dialog = await fillMonths(page, data)
  await dialog.getByLabel("見た目").selectOption("line")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(data.getByRole("img", { name: "折れ線グラフ" }).locator("[data-line]")).toHaveCount(1)
  // 値の列（売上）を消して、目標を文字の列にする
  await data.dblclick()
  await dialog.getByRole("button", { name: "列の設定…" }).click()
  const modal = page.getByRole("dialog", { name: "列の設定" })
  await modal.getByRole("button", { name: "列を消す" }).nth(1).click()
  await modal.getByLabel("列の型").nth(1).selectOption("text")
  await modal.getByRole("button", { name: "確定" }).click()
  // 値が無いので確定を押せない
  await expect(dialog.getByRole("button", { name: "確定" })).toBeDisabled()
  await dialog.getByLabel("見た目").selectOption("table")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(data.locator("th")).toHaveText(["月", "目標"])
})

test("入りきらない項目の文字は傾けられ、選んでいる間は文字の領域のつまみで広げ縮めできる。「選んだ行だけ」なら、表の行の印の行の文字だけが出る", async ({
  page,
}) => {
  await openFirstBook(page)
  const data = await addData(page)
  const dialog = await fillMonths(page, data)
  await dialog.getByLabel("見た目").selectOption("bar")
  await dialog.getByLabel("入りきらない文字").selectOption("rotate")
  await dialog.getByRole("button", { name: "確定" }).click()
  const labels = data.locator("[data-categories] text")
  await expect(labels.first()).toHaveAttribute("transform", /rotate\(-45/)
  // 選んでいる間だけつまみが出る。上へドラッグすると文字の領域が広がり、描く所が低くなる
  await page.mouse.click(5, 5)
  await expect(data.locator("[data-label-grip]")).toHaveCount(0)
  await data.click()
  const grip = data.locator("[data-label-grip]")
  const before = (await grip.boundingBox())!
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2 - 10, { steps: 4 })
  await page.mouse.up()
  // 動かした量だけ広がる（ドラッグの途中で足し重ねない）
  await expect.poll(async () => Math.round(before.y - (await grip.boundingBox())!.y)).toBe(10)
  // 選んだ行だけ（2 行目の印）
  await data.dblclick()
  await dialog.getByLabel("入りきらない文字").selectOption("skip")
  await dialog.getByLabel("出す文字").selectOption("picked")
  await dialog.getByLabel("文字を出す").nth(1).check()
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(labels).toHaveText(["2月"])
})

test("データにもキャプションと本文を書け、表やグラフの上か下に出し、出さないこともできる。選んでいる間は本文の列の端のつまみで幅を変えられる", async ({
  page,
}) => {
  await openFirstBook(page)
  const data = await addData(page)
  const dialog = await fillMonths(page, data)
  await dialog.getByLabel("キャプション", { exact: true }).fill("月ごとの売上")
  await dialog.getByLabel("本文", { exact: true }).fill("目標を上回ったのは 2 月だけ")
  await dialog.getByRole("button", { name: "確定" }).click()
  const block = data.locator("[data-text-block]")
  await expect(block).toContainText("月ごとの売上")
  // 上なら表より上、下ならグラフより下
  const table = data.locator("table")
  expect((await block.boundingBox())!.y).toBeLessThan((await table.boundingBox())!.y)
  await data.dblclick()
  await dialog.getByLabel("見た目").selectOption("bar")
  await dialog.getByLabel("文字の置き場所").selectOption("bottom")
  await dialog.getByRole("button", { name: "確定" }).click()
  const chart = data.getByRole("img", { name: "棒グラフ" })
  expect((await block.boundingBox())!.y).toBeGreaterThan((await chart.boundingBox())!.y)
  // 本文の列の端のつまみで、本文の列を狭める
  await data.click()
  const right = data.locator('[data-body-grip="right"]')
  const r = (await right.boundingBox())!
  const before = (await data.locator("[data-text-block] [data-line]").first().boundingBox())!.width
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
  await page.mouse.down()
  await page.mouse.move(r.x + r.width / 2 - 20, r.y + r.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect
    .poll(async () => (await data.locator("[data-text-block] [data-line]").first().boundingBox())!.width)
    .toBeLessThan(before)
  // 出さない
  await data.dblclick()
  await dialog.getByLabel("文字の置き場所").selectOption("none")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(block).toHaveCount(0)
})

test("グラフは、表を入れたときと見た目を変えたときに動く（棒は伸び、折れ線は引かれる）。OS で動きを減らす設定なら動かない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await openFirstBook(page)
  const data = await addData(page)
  const dialog = await fillMonths(page, data)
  await dialog.getByLabel("見た目").selectOption("bar")
  await dialog.getByRole("button", { name: "確定" }).click()
  const svg = data.getByRole("img", { name: "棒グラフ" })
  await expect(svg).toHaveAttribute("data-motion", "data")
  const animation = (selector: string) =>
    svg
      .locator(selector)
      .first()
      .evaluate(e => getComputedStyle(e).animationName)
  expect(await animation("[data-bar]")).toContain("grow-y")
  await data.dblclick()
  await dialog.getByLabel("見た目").selectOption("line")
  await dialog.getByRole("button", { name: "確定" }).click()
  const line = data.getByRole("img", { name: "折れ線グラフ" })
  await expect(line).toHaveAttribute("data-motion", "look")
  expect(
    await line
      .locator("[data-line]")
      .first()
      .evaluate(e => getComputedStyle(e).animationName),
  ).toContain("draw")
  await page.emulateMedia({ reducedMotion: "reduce" })
  expect(
    await line
      .locator("[data-line]")
      .first()
      .evaluate(e => getComputedStyle(e).animationName),
  ).toBe("none")
})

test("ページのタブの右クリックの「複製」で図のページを写せる。データのあるページは写せず、トーストで知らせる", async ({
  page,
}) => {
  await openFirstBook(page)
  const tabs = page.getByRole("tab")
  await expect(tabs).toHaveCount(1)
  await tabs.first().click({ button: "right" })
  await page.getByRole("menuitem", { name: "複製" }).click()
  await expect(tabs).toHaveCount(2)
  // 写したページが開いている。そこにデータを置くと、複製できない
  await addData(page)
  await page.getByRole("tab", { selected: true }).click({ button: "right" })
  await page.getByRole("menuitem", { name: "複製" }).click()
  await expect(page.getByText("コピーできない形があります")).toBeVisible()
  await expect(tabs).toHaveCount(2)
})

test("インポート: 貼った表がプレビューに出て、列ごとに型と空を 0 にするかを選び、取り込むと格子が入れ替わる。CSV のファイルも選べる", async ({
  page,
}) => {
  await openFirstBook(page)
  const data = await addData(page)
  await data.dblclick()
  const dialog = dataDialog(page)
  await dialog.getByRole("button", { name: "インポート…" }).click()
  const modal = page.getByRole("dialog", { name: "表のインポート" })
  await expect(modal.getByRole("button", { name: "取り込む" })).toBeDisabled()
  // 貼り付けの的に貼ると、すぐプレビュー（1 行目は列の名前。型は推し量り、読み方の細かな場合は draft-import.test.ts）
  await modal.getByLabel("ここに表を貼り付け（Ctrl+V）").evaluate(el => {
    const clip = new DataTransfer()
    clip.setData("text/plain", "月\t売上\t件数\n4月\t1,200\t12\n5月\t\t\n")
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: clip, bubbles: true, cancelable: true }))
  })
  await expect(modal.locator("tbody tr")).toHaveCount(2)
  await expect(modal.getByLabel("月: 列の型")).toHaveValue("text")
  await expect(modal.getByLabel("件数: 列の型")).toHaveValue("number")
  // 空を 0 にしない数の列の空のセルは赤い
  const empty = modal.locator("tbody tr").nth(1).locator("td").nth(2)
  await expect(empty).toHaveAttribute("aria-invalid", "false")
  await modal.locator("thead th").nth(3).getByLabel("空を 0 にする").uncheck()
  await expect(empty).toHaveAttribute("aria-invalid", "true")
  // 赤いセルがあっても取り込め、格子でも赤く、確定は押せない
  await modal.getByRole("button", { name: "取り込む" }).click()
  await expect(modal).toBeHidden()
  await expect(dialog.locator("thead th")).toHaveText(["", "文字月", "数売上", "数件数"])
  await expect(cellAt(dialog, 1, 2)).toHaveAttribute("aria-invalid", "true")
  await expect(dialog.getByRole("button", { name: "確定" })).toBeDisabled()
  await cellAt(dialog, 1, 2).click()
  await page.keyboard.type("7")
  await page.keyboard.press("ArrowUp")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  await expect(data.locator("th")).toHaveText(["月", "売上", "件数"])
  await expect(data.locator("td")).toHaveText(["4月", "1200", "12", "5月", "0", "7"])
  // 1 行目を列の名前にしないと、今の列の名前を残す。CSV のファイルからも取り込める
  await data.dblclick()
  await dialog.getByRole("button", { name: "インポート…" }).click()
  await modal.getByLabel("1 行目を列の名前にする").uncheck()
  await modal.locator('input[type="file"]').setInputFiles({
    name: "table.csv",
    mimeType: "text/csv",
    buffer: Buffer.from('6月,"2,000",3\n'),
  })
  await expect(modal.locator("tbody td")).toHaveText(["6月", "2,000", "3"])
  await modal.getByRole("button", { name: "取り込む" }).click()
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(data.locator("th")).toHaveText(["月", "売上", "件数"])
  await expect(data.locator("td")).toHaveText(["6月", "2000", "3"])
})
