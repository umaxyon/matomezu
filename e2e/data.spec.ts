import { expect, type Page, test } from "./fixtures"
import { userPerform } from "./helpers/ai"
import {
  addDataset,
  cellAt,
  dataDialog,
  datasetSheet,
  MONTHS,
  pointChart,
  setColumns,
  typeCells,
} from "./helpers/data-grid"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { afterFrames } from "./helpers/frames"
import { items } from "./helpers/paper"
import { openFirstBook, stagesUrl } from "./helpers/url"

// グラフの動きで棒や点の大きさが変わる間に測らないよう、OS の動きを減らす設定で開く（動きを確かめるテストは除く）
test.use({ reducedMotion: "reduce" })

// データを紙の (120, 120) に置き、置いたデータを返す
async function addData(page: Page) {
  await pickFooterMenuTool(page, "チャート")
  const paper = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  await page.mouse.click(paper.x + 120, paper.y + 120)
  const placed = items(page).filter({ has: page.locator("[data-empty]") })
  await expect(placed).toHaveCount(1)
  return page.locator(`[data-item="${await placed.getAttribute("data-item")}"]`)
}

// データセット dataset のページを、ブックの外のページとして開く
const openDataset = (page: Page, dataset: string) => page.goto(stagesUrl([{ book: null, page: dataset }]))

test("データを置くと点線の枠に No Data と出る。編集のダイアログの「新しいデータセットを作る」でデータセットのページが開き、列を決めて打つとその場で残る。チャートは置いたときの大きさのまま表を描く", async ({
  page,
}) => {
  await openFirstBook(page)
  const data = await addData(page)
  await expect(data).toHaveText("No Data")
  const before = (await data.boundingBox())!
  await data.dblclick()
  await dataDialog(page).getByRole("button", { name: "新しいデータセットを作る" }).click()
  const sheet = datasetSheet(page)
  await expect(sheet.getByRole("heading", { name: /^データセット/ })).toBeVisible()
  await expect(sheet.getByText("列がまだありません")).toBeVisible()
  await setColumns(page, sheet, [
    ["月", "text"],
    ["売上", "number"],
  ])
  // 型は列の名前の上に出る。行が無いときは「＋ 行を足す」
  await expect(sheet.locator("thead th")).toHaveText(["", "文字月", "数売上"])
  await sheet.getByRole("button", { name: "＋ 行を足す" }).click()
  await typeCells(page, sheet, [
    ["1月", "12"],
    ["2月", "たくさん"],
  ])
  // 数の列に数でない文字を書くと、そのセルは決まらず、打っている所に赤い印が付く。Escape で打つ前に戻る
  const input = sheet.getByLabel("データセットのセル")
  await expect(input).toHaveAttribute("aria-invalid", "true")
  await page.keyboard.press("Escape")
  await expect(input).toHaveAttribute("aria-invalid", "false")
  // 選んだセルで打つと上書きで入る。桁区切りのカンマは数と読む
  await cellAt(sheet, 1, 1).click()
  await page.keyboard.type("1,030")
  await page.keyboard.press("ArrowUp")
  await expect(cellAt(sheet, 1, 1)).toHaveText("1030")
  // 数として読めないセルがあるので、月の列は数にできない
  await sheet.getByRole("button", { name: "列の設定…" }).click()
  const modal = page.getByRole("dialog", { name: "列の設定" })
  await modal.getByLabel("列の型").nth(0).selectOption("number")
  await modal.getByRole("button", { name: "確定" }).click()
  await expect(modal.getByRole("alert")).toHaveText("数でないセルがあります")
  await modal.getByRole("button", { name: "キャンセル" }).click()
  // 図面に戻ると、チャートは今の表を、置いたときの大きさのまま描く
  await openFirstBook(page)
  await expect(data.locator("th")).toHaveText(["月", "売上"])
  await expect(data.locator("td")).toHaveText(["1月", "12", "2月", "1030"])
  const after = (await data.boundingBox())!
  expect(after.width).toBeCloseTo(before.width, 0)
  expect(after.height).toBeCloseTo(before.height, 0)
})

test("データセットの格子は表計算のように打てる: 矢印・Enter・Tab で動き、F2 で入って Escape で戻し、Delete で消し、タブ区切りの文字を貼れる。行番号の右クリックで行を足し消しできる", async ({
  page,
}) => {
  const dataset = await addDataset(
    page,
    "格子",
    [
      { name: "名前", type: "text" },
      { name: "数", type: "number" },
      { name: "点", type: "number" },
    ],
    [["", 0, 0]],
  )
  await openDataset(page, dataset)
  const sheet = datasetSheet(page)
  await expect(sheet.locator("tbody td")).toHaveText(["", "0", "0"])
  // 貼り付け: 選んだセルから右下へ、下にはみ出す行は足す（読み方の細かな場合は draft-grid.test.ts）
  // 表計算から写した字を、ページの外の一時の textarea で OS のクリップボードに写す（終わったら外す）
  await page.evaluate(() => {
    const area = document.createElement("textarea")
    area.id = "e2e-clip"
    area.value = "1\t2\n3\t4"
    document.body.append(area)
    area.select()
  })
  await page.keyboard.press("ControlOrMeta+c")
  await page.evaluate(() => document.getElementById("e2e-clip")?.remove())
  await cellAt(sheet, 0, 1).click()
  const input = sheet.getByLabel("データセットのセル")
  await page.keyboard.press("ControlOrMeta+v")
  await expect(sheet.locator("tbody tr")).toHaveCount(2)
  await expect(sheet.locator("tbody td")).toHaveText(["", "1", "2", "", "3", "4"])
  // 矢印で動き、選んだセルで打つと上書き。Enter で決めて下へ
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.type("a")
  await page.keyboard.press("Enter")
  await page.keyboard.type("b")
  await page.keyboard.press("ArrowUp")
  await expect(cellAt(sheet, 0, 0)).toHaveText("a")
  await expect(cellAt(sheet, 1, 0)).toHaveText("b")
  // F2 で入ると今の文字の末尾に書け、矢印は文字の中を動く。Escape で入る前に戻す
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("F2")
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.type("z")
  await expect(input).toHaveValue("zb")
  await page.keyboard.press("Escape")
  await expect(cellAt(sheet, 1, 0)).toHaveText("b")
  // Delete で中を消す（空を 0 にする列は 0）
  await page.keyboard.press("Tab")
  await page.keyboard.press("Delete")
  await expect(cellAt(sheet, 1, 1)).toHaveText("0")
  // 行番号の右クリックのメニューで、上に行を足す・行を消す
  await sheet.locator('th[data-row="0"]').click({ button: "right" })
  await page.getByRole("menuitem", { name: "上に行を足す" }).click()
  await expect(sheet.locator("tbody tr")).toHaveCount(3)
  await expect(cellAt(sheet, 1, 0)).toHaveText("a")
  await sheet.locator('th[data-row="2"]').click({ button: "right" })
  await page.getByRole("menuitem", { name: "行を消す" }).click()
  await expect(sheet.locator("tbody tr")).toHaveCount(2)
  await expect(sheet.locator("tbody td")).toHaveText(["", "0", "0", "a", "1", "2"])
})

test("列の設定で、つまみを上下にドラッグして列の順を入れ替えられる。空を 0 にしない列は残る", async ({ page }) => {
  const dataset = await addDataset(page, "列の順", MONTHS.columns, [["1月", 12, 15]])
  await openDataset(page, dataset)
  const sheet = datasetSheet(page)
  await sheet.getByRole("button", { name: "列の設定…" }).click()
  const modal = page.getByRole("dialog", { name: "列の設定" })
  // 名前と型のボックスは、焦点の有る行も、文字の列も数の列も、同じ幅で縦にそろう
  for (const label of ["列の名前", "列の型"]) {
    const boxes = await modal.getByLabel(label).evaluateAll(els =>
      els.map(e => {
        const r = e.getBoundingClientRect()
        return [Math.round(r.left), Math.round(r.width)]
      }),
    )
    expect(boxes).toHaveLength(3)
    expect(new Set(boxes.map(String)).size).toBe(1)
  }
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
  await expect(sheet.locator("tbody td")).toHaveText(["1月", "15", "12"])
  // 開き直すと、空を 0 にしない列のまま
  await page.reload()
  await sheet.getByRole("button", { name: "列の設定…" }).click()
  const zero = modal.getByRole("checkbox", { name: "空を 0 にする" })
  await expect(zero.nth(0)).not.toBeChecked()
  await expect(zero.nth(1)).toBeChecked()
})

// 置いたデータに、月（文字）と売上・目標（数）のデータセットを指させ、編集のダイアログを開く
async function fillMonths(page: Page, data: ReturnType<Page["locator"]>) {
  await pointChart(page, data, await addDataset(page, "月", MONTHS.columns, MONTHS.rows))
  await expect(data.locator("th")).toHaveText(["月", "売上", "目標"])
  await data.dblclick()
  return dataDialog(page)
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

test("表の列のビジュアルを星にすると、セルの値を刻みの近い方に丸めた数だけ星を塗り、値の数も出せる。星は数の列だけ選べる", async ({
  page,
}) => {
  await openFirstBook(page)
  const data = await addData(page)
  const columns = [
    { name: "名前", type: "text" },
    { name: "評価", type: "number" },
  ] as const
  await pointChart(
    page,
    data,
    await addDataset(page, "評価", columns, [
      ["A", 3.7],
      ["B", 1.2],
    ]),
  )
  await data.dblclick()
  const dialog = dataDialog(page)
  await dialog.getByLabel("列", { exact: true }).selectOption({ label: "名前" })
  await expect(dialog.getByRole("radio", { name: "星" })).toBeDisabled()
  await dialog.getByLabel("列", { exact: true }).selectOption({ label: "評価" })
  await dialog.getByRole("radio", { name: "星" }).check({ force: true })
  await expect(dialog.getByLabel("星の数")).toHaveValue("5")
  await dialog.getByLabel("刻み").selectOption("half")
  await dialog.getByRole("checkbox", { name: "値の数を出す" }).check()
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  // 3.7 は半分の刻みで 3.5、1.2 は 1。星は 5 つ
  const stars = data.locator("td").getByRole("img")
  await expect(stars).toHaveCount(2)
  await expect(stars.first().locator("polygon[fill='none']")).toHaveCount(5)
  await expect(stars.first()).toContainText("3.7")
  const filled = stars.first().locator("svg[overflow='hidden']")
  await expect(filled).toHaveCount(4)
  await expect(filled.last()).toHaveAttribute("width", "10")
  await expect(stars.last().locator("svg[overflow='hidden']")).toHaveCount(1)
})

test("棒グラフ（縦向き）と折れ線グラフでは、値を 2 列以上選ぶと列ごとに棒か折れ線かを選べ、確定すると重ねて描く。1 列だけのときと横向きの棒では選べない", async ({
  page,
}) => {
  await openFirstBook(page)
  const data = await addData(page)
  const dialog = await fillMonths(page, data)
  await dialog.getByLabel("見た目").selectOption("bar")
  const target = dialog.getByRole("group", { name: "目標" })
  const sales = dialog.getByRole("group", { name: "売上" })
  await expect(sales).toHaveCount(0)
  await dialog.getByRole("checkbox", { name: "目標" }).check()
  await expect(sales.getByRole("button", { name: "棒グラフ" })).toHaveAttribute("aria-pressed", "true")
  await target.getByRole("button", { name: "折れ線グラフ" }).click()
  await expect(target.getByRole("button", { name: "折れ線グラフ" })).toHaveAttribute("aria-pressed", "true")
  await expect(target.getByRole("button", { name: "棒グラフ" })).toHaveAttribute("aria-pressed", "false")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  const chart = data.getByRole("img", { name: "棒グラフ" })
  await expect(chart.locator("[data-bar]")).toHaveCount(3)
  await expect(chart.locator("[data-line]")).toHaveCount(1)
  // 開き直すと選んだ描き方のまま。横向きにすると選ぶ所が消える
  await data.dblclick()
  await expect(target.getByRole("button", { name: "折れ線グラフ" })).toHaveAttribute("aria-pressed", "true")
  await dialog.getByLabel("向き").selectOption("horizontal")
  await expect(target).toHaveCount(0)
  await dialog.getByLabel("向き").selectOption("vertical")
  // 折れ線グラフでは既定が折れ線で、棒にした列だけ棒になる
  await dialog.getByLabel("見た目").selectOption("line")
  // 並べ方は、棒で描く列があるときだけ選べる
  await expect(dialog.getByLabel("並べ方")).toHaveCount(0)
  await sales.getByRole("button", { name: "棒グラフ" }).click()
  await expect(dialog.getByLabel("並べ方")).toBeVisible()
  await dialog.getByRole("button", { name: "確定" }).click()
  const lines = data.getByRole("img", { name: "折れ線グラフ" })
  await expect(lines.locator("[data-bar]")).toHaveCount(3)
  await expect(lines.locator("[data-line]")).toHaveCount(1)
  // 1 列だけなら選べない
  await data.dblclick()
  await dialog.getByRole("checkbox", { name: "目標" }).uncheck()
  await expect(sales).toHaveCount(0)
})

test("見た目をレーダーにすると、行 1 つが軸 1 本になり、値の列ごとに多角形を描く。頂点にポインタを乗せると、その軸の全部の値の吹き出しが出る", async ({
  page,
}) => {
  await openFirstBook(page)
  const data = await addData(page)
  const dialog = await fillMonths(page, data)
  await dialog.getByLabel("見た目").selectOption("radar")
  await expect(dialog.getByLabel("ラベル")).toHaveValue("0")
  await dialog.getByRole("checkbox", { name: "目標" }).check()
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  const chart = data.getByRole("img", { name: "レーダーチャート" })
  await expect(chart.locator("[data-area]")).toHaveCount(2)
  await expect(chart.locator("[data-categories] text")).toHaveText(["1月", "2月", "3月"])
  await expect(chart.locator("[data-legend] text")).toHaveText(["売上", "目標"])
  // 後に描く系列の頂点（小さな図では先の系列の頂点に重なる）
  await chart.locator("[data-area]").nth(1).locator("[data-vertex]").nth(1).hover()
  const tip = data.getByRole("tooltip")
  await expect(tip).toContainText("2月")
  await expect(tip).toContainText("30")
  await expect(tip).toContainText("20")
})

test("データセットの列を消したり文字の列にしたりすると、チャートはその列の値の軸を外して描き、ダイアログでは値が無ければ確定を押せない", async ({
  page,
}) => {
  await openFirstBook(page)
  const data = await addData(page)
  const dataset = await addDataset(page, "月", MONTHS.columns, MONTHS.rows)
  await pointChart(page, data, dataset)
  await data.dblclick()
  const dialog = dataDialog(page)
  await dialog.getByLabel("見た目").selectOption("line")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(data.getByRole("img", { name: "折れ線グラフ" }).locator("[data-line]")).toHaveCount(1)
  // データセットのページで、値の列（売上）を消して、目標を文字の列にする
  await openDataset(page, dataset)
  const sheet = datasetSheet(page)
  await sheet.getByRole("button", { name: "列の設定…" }).click()
  const modal = page.getByRole("dialog", { name: "列の設定" })
  await modal.getByRole("button", { name: "列を消す" }).nth(1).click()
  await modal.getByLabel("列の型").nth(1).selectOption("text")
  await modal.getByRole("button", { name: "確定" }).click()
  await expect(sheet.locator("thead th")).toHaveText(["", "文字月", "文字目標"])
  // チャートは線を引かない。ダイアログは値が無いので確定を押せず、表にすれば確定できる
  await openFirstBook(page)
  await expect(data).toContainText("軸を選んでください")
  await expect(data.locator("[data-line]")).toHaveCount(0)
  await data.dblclick()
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
  await dialog.getByRole("checkbox", { name: "2月" }).check()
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

test("グラフは、データセットの表が変わったときと見た目を変えたときに動く（棒は伸び、折れ線は引かれる）。OS で動きを減らす設定なら動かない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await openFirstBook(page)
  const data = await addData(page)
  const dataset = await addDataset(page, "月", MONTHS.columns, MONTHS.rows)
  await pointChart(page, data, dataset)
  await data.dblclick()
  const dialog = dataDialog(page)
  await dialog.getByLabel("見た目").selectOption("bar")
  await dialog.getByRole("button", { name: "確定" }).click()
  const svg = data.getByRole("img", { name: "棒グラフ" })
  await expect(svg.locator("[data-bar]")).toHaveCount(3)
  // データセットに行を足すと、表が変わったので動く
  const added = await userPerform(
    page,
    "@matomezu/base:page-update",
    { fields: { addRows: [{ cells: ["4月", 40, 30] }] } },
    { page: dataset },
  )
  expect(added.ok).toBe(true)
  await expect(svg.locator("[data-bar]")).toHaveCount(4)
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

test("ページのタブの右クリックの「複製」で図のページを写せる。データのあるページも写せ、写したチャートは同じデータセットを指す", async ({
  page,
}) => {
  await openFirstBook(page)
  const tabs = page.getByRole("tab")
  await expect(tabs).toHaveCount(1)
  const data = await addData(page)
  await pointChart(page, data, await addDataset(page, "月", MONTHS.columns, MONTHS.rows))
  await expect(data.locator("th")).toHaveText(["月", "売上", "目標"])
  await tabs.first().click({ button: "right" })
  await page.getByRole("menuitem", { name: "複製" }).click()
  await expect(tabs).toHaveCount(2)
  // 写したページが開いていて、写したチャートも同じ表を描く
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true")
  await expect(items(page).locator("th")).toHaveText(["月", "売上", "目標"])
})

test("インポート: 貼った表がプレビューに出て、列ごとに型と空を 0 にするかを選び、取り込むと表が入れ替わる。CSV のファイルも選べる", async ({
  page,
}) => {
  const dataset = await addDataset(page, "取り込み", [], [])
  await openDataset(page, dataset)
  const sheet = datasetSheet(page)
  await sheet.getByRole("button", { name: "インポート…" }).click()
  const modal = page.getByRole("dialog", { name: "表のインポート" })
  await expect(modal.getByRole("button", { name: "取り込む" })).toBeDisabled()
  // 貼り付けの的に貼ると、すぐプレビュー（1 行目は列の名前。型は推し量り、読み方の細かな場合は draft-import.test.ts）
  await modal.getByLabel("ここに表を貼り付け（Ctrl+V）").evaluate(el => {
    const clip = new DataTransfer()
    clip.setData("text/plain", "月\t売上\t件数\n4月\t1,200\t12\n5月\t\t7\n")
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: clip, bubbles: true, cancelable: true }))
  })
  await expect(modal.locator("tbody tr")).toHaveCount(2)
  await expect(modal.getByLabel("月: 列の型")).toHaveValue("text")
  await expect(modal.getByLabel("件数: 列の型")).toHaveValue("number")
  // 空を 0 にしない数の列の空のセルは赤い
  const empty = modal.locator("tbody tr").nth(1).locator("td").nth(1)
  await expect(empty).toHaveAttribute("aria-invalid", "false")
  await modal.locator("thead th").nth(2).getByLabel("空を 0 にする").uncheck()
  await expect(empty).toHaveAttribute("aria-invalid", "true")
  await modal.locator("thead th").nth(2).getByLabel("空を 0 にする").check()
  await modal.getByRole("button", { name: "取り込む" }).click()
  await expect(modal).toBeHidden()
  await expect(sheet.locator("thead th")).toHaveText(["", "文字月", "数売上", "数件数"])
  await expect(sheet.locator("tbody td")).toHaveText(["4月", "1200", "12", "5月", "0", "7"])
  // 1 行目を列の名前にしないと、今の列の名前を残す。CSV のファイルからも取り込める
  await sheet.getByRole("button", { name: "インポート…" }).click()
  await modal.getByLabel("1 行目を列の名前にする").uncheck()
  await modal.locator('input[type="file"]').setInputFiles({
    name: "table.csv",
    mimeType: "text/csv",
    buffer: Buffer.from('6月,"2,000",3\n'),
  })
  await expect(modal.locator("tbody td")).toHaveText(["6月", "2,000", "3"])
  await modal.getByRole("button", { name: "取り込む" }).click()
  await expect(sheet.locator("thead th")).toHaveText(["", "文字月", "数売上", "数件数"])
  await expect(sheet.locator("tbody td")).toHaveText(["6月", "2000", "3"])
})

test("編集のダイアログの「別のデータセットを選ぶ…」で書庫がデータセットのフォルダで開き、帯に「データセットを選ぶ」と出る。行を押すとチャートがそれを指して書庫が閉じ、書いた軸のまま描く。［取消］は書庫を閉じるだけ", async ({
  page,
}) => {
  await openFirstBook(page)
  const data = await addData(page)
  await pointChart(page, data, await addDataset(page, "月", MONTHS.columns, MONTHS.rows))
  await addDataset(page, "四半期", MONTHS.columns, [
    ["Q1", 40, 50],
    ["Q2", 60, 55],
  ])
  const dialog = dataDialog(page)
  await data.dblclick()
  await dialog.getByLabel("見た目").selectOption("bar")
  await dialog.getByRole("button", { name: "確定" }).click()
  const categories = data.locator("[data-categories] text")
  await expect(categories).toHaveText(["1月", "2月", "3月"])
  // ［取消］: 書庫を閉じ、ダイアログは開き直さない。チャートはそのまま
  await data.dblclick()
  await dialog.getByRole("button", { name: "別のデータセットを選ぶ…" }).click()
  const band = page.getByRole("status").filter({ hasText: "データセットを選ぶ" })
  await expect(band).toBeVisible()
  await band.getByRole("button", { name: "取消" }).click()
  await expect(band).toBeHidden()
  await expect(dialog).toBeHidden()
  await expect(categories).toHaveText(["1月", "2月", "3月"])
  // 選ぶ: 行を押すと、すぐチャートがそれを指し、書庫が閉じる
  await data.dblclick()
  await dialog.getByRole("button", { name: "別のデータセットを選ぶ…" }).click()
  await expect(band).toBeVisible()
  await page
    .getByText(/^四半期 /)
    .first()
    .click()
  await expect(band).toBeHidden()
  await expect(categories).toHaveText(["Q1", "Q2"])
})

for (const skin of ["light", "dark"]) {
  test.describe(`データセットのスキン ${skin}`, () => {
    test.use({ settings: { "@matomezu/base:skin": `@matomezu/base:${skin}` } })

    test("表とダイアログが全体設定の色を使い、短い表の罫線は最終行で止まる", async ({ page }) => {
      const dataset = await addDataset(page, "在庫表", [{ name: "在庫数", type: "number" }], [[24]])
      await openDataset(page, dataset)
      await expect(page.locator("html")).toHaveAttribute("data-skin", `@matomezu/base:${skin}`)
      const table = page.getByRole("table")
      await expect(table).toBeVisible()
      // ブラウザの計算後の色を、選んだスキンの役の色と同じ形式で比べる。
      const color = (role: string) =>
        page.evaluate(role => {
          const probe = document.createElement("span")
          probe.style.color = `var(--skin-${role})`
          document.body.append(probe)
          const value = getComputedStyle(probe).color
          probe.remove()
          return value
        }, role)
      await expect(table.getByRole("columnheader").last()).toHaveCSS("background-color", await color("surface-muted"))
      await expect(table.getByRole("rowheader")).toHaveCSS("background-color", await color("surface-muted"))
      await expect(table.getByRole("cell")).toHaveCSS("background-color", await color("surface-raised"))
      expect(
        await table.evaluate(el =>
          Math.abs(el.parentElement!.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom),
        ),
      ).toBeLessThan(2)
      await page.getByRole("button", { name: "列の設定…" }).click()
      const columns = page.getByRole("dialog", { name: "列の設定" })
      await expect(columns.getByLabel("列の名前")).toHaveCSS("background-color", await color("surface-muted"))
      await expect(columns.getByRole("combobox")).toHaveCSS("background-color", await color("surface-muted"))
      await expect(columns.getByRole("checkbox")).toHaveCSS("accent-color", await color("accent"))
      await columns.getByRole("button", { name: "キャンセル" }).click()
      await page.getByRole("button", { name: "インポート…" }).click()
      const importing = page.getByRole("dialog", { name: "表のインポート" })
      await expect(importing.getByRole("textbox")).toHaveCSS("background-color", await color("surface-muted"))
      await expect(importing.getByRole("checkbox")).toHaveCSS("accent-color", await color("accent"))
    })
  })
}

test("画面を分割した右のステージから開いた列の設定でも、列の名前に絵文字のボタンが出て、開いた絵文字パネルは中をスクロールしても閉じない", async ({
  page,
}) => {
  const dataset = await addDataset(page, "表", MONTHS.columns, [["1月", 12, 15]])
  await page.goto(stagesUrl([{ book: null }, { book: null, page: dataset }]))
  await page.getByRole("button", { name: "列の設定…" }).click()
  // ダイアログは窓の真ん中に出るので、列の名前は右のステージの外にある
  const modal = page.getByRole("dialog", { name: "列の設定" })
  const field = modal.getByLabel("列の名前").first()
  await field.focus()
  const stage = (await page.getByRole("region", { name: "ステージ" }).nth(1).boundingBox())!
  const at = (await field.boundingBox())!
  expect(at.x + at.width).toBeLessThan(stage.x)
  await modal.getByRole("button", { name: "絵文字", exact: true }).click()
  const panel = page.getByRole("dialog", { name: "絵文字" })
  await expect(panel).toBeVisible()
  const scrolled = await panel.evaluate(p => {
    const list = [...p.querySelectorAll("*")].find(
      e => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight,
    )
    if (!list) throw new Error("スクロールする一覧が無い")
    return new Promise<number>(done => {
      list.addEventListener("scroll", () => done(list.scrollTop), { once: true })
      list.scrollTop = 100
    })
  })
  expect(scrolled).toBeGreaterThan(0)
  await afterFrames(page)
  await expect(panel).toBeVisible()
})
