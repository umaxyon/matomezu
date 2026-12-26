import { expect, test } from "./fixtures"
import { aiView, aiWrite } from "./helpers/ai"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { afterFrames } from "./helpers/frames"
import { addList, addRow } from "./helpers/list"
import { addBox, items, zoomOf } from "./helpers/paper"
import { picker, pickTool } from "./helpers/tool-picker"
import { openFirstBook } from "./helpers/url"

test("ツールボックスのリストで置くと、キャプションの見出しと「＋」の行だけのリストが出る。「＋」で行を足し、ダブルクリックで行を変え、右クリックや編集のダイアログの「行を削除」で消す", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "買い物")
  await expect(list.getByRole("listitem")).toHaveCount(0)
  await addRow(page, list, "牛乳")
  await addRow(page, list, "卵", "6 個")
  await expect(list.getByRole("listitem")).toHaveText(["牛乳", "卵6 個"])
  // 行のダブルクリックは行の編集（リストの設定ではない）
  await list.getByRole("listitem").first().dblclick()
  const edit = page.getByRole("dialog", { name: "行の編集" })
  await expect(edit.getByLabel("キャプション", { exact: true })).toHaveText("牛乳")
  await edit.getByLabel("キャプション", { exact: true }).fill("豆乳")
  await edit.getByRole("button", { name: "確定" }).click()
  await expect(list.getByRole("listitem").first()).toHaveText("豆乳")
  // 行の右クリックで行のメニュー
  await list.getByRole("listitem").first().click({ button: "right" })
  const menu = page.getByRole("menu")
  await expect(menu.getByRole("menuitem")).toHaveText([
    "右プレスメニューSpace",
    "下に行を追加",
    "行の編集…",
    "行を削除",
  ])
  await menu.getByRole("menuitem", { name: "行を削除" }).click()
  await expect(list.getByRole("listitem")).toHaveText(["卵6 個"])
  // 編集のダイアログの「行を削除」は、確かめずに行を消して閉じる。追加のダイアログには無い
  await list.getByRole("listitem").first().dblclick()
  await edit.getByRole("button", { name: "行を削除" }).click()
  await expect(edit).toBeHidden()
  await expect(list.getByRole("listitem")).toHaveCount(0)
  await list.getByRole("button", { name: "行の追加" }).click()
  await expect(page.getByRole("dialog", { name: "行の追加" }).getByRole("button", { name: "行を削除" })).toHaveCount(0)
})

test("リストの設定で追加ボタンを切ると「＋」が消え、行の右クリックの「下に行を追加」でその行のすぐ下に足す。行を全部消すと「＋」が出る", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "手順")
  await addRow(page, list, "一")
  await addRow(page, list, "三")
  await list.getByText("手順").dblclick()
  const dialog = page.getByRole("dialog", { name: "リストの編集" })
  await dialog.getByRole("switch", { name: "追加ボタン" }).click()
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(list.getByRole("button", { name: "行の追加" })).toHaveCount(0)
  await list.getByRole("listitem").first().click({ button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "下に行を追加" }).click()
  const add = page.getByRole("dialog", { name: "行の追加" })
  await add.getByLabel("キャプション", { exact: true }).fill("二")
  await add.getByRole("button", { name: "追加" }).click()
  await expect(list.getByRole("listitem")).toHaveText(["一", "二", "三"])
  for (let i = 0; i < 3; i++) {
    await list.getByRole("listitem").first().click({ button: "right" })
    await page.getByRole("menu").getByRole("menuitem", { name: "行を削除" }).click()
  }
  await expect(list.getByRole("listitem")).toHaveCount(0)
  await expect(list.getByRole("button", { name: "行の追加" })).toBeVisible()
})

test("チェックリストにすると行の左にチェックが出て、押すだけで入れ切りする。チェックの入ったリストでチェックリストを切ろうとすると、その場で確かめる", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "やること")
  await addRow(page, list, "牛乳")
  // リストの設定（見出しのダブルクリック）でチェックリストにする
  await list.getByText("やること").dblclick()
  const dialog = page.getByRole("dialog", { name: "リストの編集" })
  await dialog.getByRole("switch", { name: "チェックリスト" }).click()
  await dialog.getByRole("button", { name: "確定" }).click()
  const check = list.getByRole("checkbox", { name: "チェック" })
  await check.click()
  await expect(check).toBeChecked()
  // 切ろうとすると、上に重ねたモーダルで確かめる。戻すならそのまま、消すと切れる。どちらでも設定のダイアログは開いたまま
  await list.getByText("やること").dblclick()
  const size = await dialog.boundingBox()
  await dialog.getByRole("switch", { name: "チェックリスト" }).click()
  const confirm = page.getByRole("alertdialog", { name: "チェックの状態が消えます" })
  await expect(confirm).toBeVisible()
  await confirm.getByRole("button", { name: "戻す" }).click()
  await expect(confirm).toBeHidden()
  await expect(dialog.getByRole("switch", { name: "チェックリスト" })).toHaveAttribute("aria-checked", "true")
  await dialog.getByRole("switch", { name: "チェックリスト" }).click()
  await page.keyboard.press("Escape") // Escape はモーダルだけを閉じる
  await expect(confirm).toBeHidden()
  await expect(dialog).toBeVisible()
  await dialog.getByRole("switch", { name: "チェックリスト" }).click()
  await confirm.getByRole("button", { name: "消す" }).click()
  expect(await dialog.boundingBox()).toEqual(size) // 入力Formが減ってもダイアログの大きさは変わらない
  await expect(list.getByRole("checkbox")).toHaveCount(0) // 下書きで見せる
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  await expect(list.getByRole("checkbox")).toHaveCount(0)
})

test("行がリストの高さを超えるとリストの中でスクロールし、そのホイールで紙はずれない。端に着いたら、手を止めて次に回したときから紙がずれる。行を交互に色分けできる", async ({
  page,
}) => {
  await page.clock.install()
  await openFirstBook(page)
  const list = await addList(page, "多い")
  for (const n of [1, 2, 3, 4, 5]) await addRow(page, list, `行 ${n}`)
  const rows = list.locator("ul").locator("..")
  expect(await rows.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  const paper = page.getByRole("img", { name: "紙" })
  const before = await paper.boundingBox()
  const at = (await rows.boundingBox())!
  await page.mouse.move(at.x + 20, at.y + 20)
  await page.mouse.wheel(0, 200)
  await expect.poll(() => rows.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  expect(await paper.boundingBox()).toEqual(before)
  // 下の端に着いたあと、手を止めて下へ回すと紙が上へずれる
  await rows.evaluate(el => {
    el.scrollTop = el.scrollHeight
  })
  await page.clock.runFor(400)
  await page.mouse.wheel(0, 100)
  await expect.poll(async () => (await paper.boundingBox())!.y).toBeLessThan(before!.y)
  // 上の端で上へ回しても、紙がずれる（手を止めてから）
  await rows.evaluate(el => {
    el.scrollTop = 0
  })
  await page.clock.runFor(400)
  const moved = (await paper.boundingBox())!.y
  await page.mouse.wheel(0, -50)
  await expect.poll(async () => (await paper.boundingBox())!.y).toBeGreaterThan(moved)
  expect(await rows.evaluate(el => el.scrollTop)).toBe(0)
  // 行を交互に色分け
  await list.getByText("多い").dblclick()
  const dialog = page.getByRole("dialog", { name: "リストの編集" })
  await dialog.getByRole("switch", { name: "行を交互に色分け" }).click()
  await dialog.getByRole("button", { name: "確定" }).click()
  // 行の地は、行の帯の内側に描く付箋（行の最初の子の中）の色
  const bg = (i: number) =>
    list
      .getByRole("listitem")
      .nth(i)
      .evaluate(el => getComputedStyle(el.firstElementChild?.firstElementChild as Element).backgroundColor)
  expect(await bg(0)).not.toBe(await bg(1))
})

test("行の下の端をドラッグすると、その行の高さが 1 行刻みで変わる。設定の「行の高さ」で全部の行をそろえ、キャンセルなら元のまま", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "高さ")
  await addRow(page, list, "一")
  await addRow(page, list, "二", "本文")
  const rows = list.getByRole("listitem")
  const height = async (i: number) => (await rows.nth(i).boundingBox())!.height
  const zoom = await zoomOf(page)
  const start = await height(0)
  expect(await height(1)).toBe(start)
  // 1 つめの行の下の端を、2 行ぶん下へ
  const grip = (await rows.nth(0).locator('[data-grip="row"]').boundingBox())!
  await page.mouse.move(grip.x + 30, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(grip.x + 30, grip.y + grip.height / 2 + 36 * zoom, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => height(0)).toBeCloseTo(start + 36 * zoom, 0)
  expect(await height(1)).toBe(start)
  // 設定で 3 行にそろえる: 全部の行が同じ高さ。確定の前から見せ、キャンセルで戻る
  await list.getByText("高さ").dblclick()
  const dialog = page.getByRole("dialog", { name: "リストの編集" })
  await dialog.getByLabel("行数").selectOption("3")
  await dialog.getByRole("button", { name: "にそろえる", exact: true }).click()
  await expect.poll(() => height(1)).toBeCloseTo(start + 36 * zoom, 0)
  expect(await height(0)).toBeCloseTo(start + 36 * zoom, 0)
  await dialog.getByRole("button", { name: "キャンセル" }).click()
  await expect.poll(() => height(1)).toBe(start)
  // 中身が見える高さにそろえる: 行ごとに、その行の本文が全部見える高さ（本文の無い行は本文なし、1 行の行は 1 行）
  await list.getByText("高さ").dblclick()
  await dialog.getByRole("button", { name: "中身が見える高さにそろえる" }).click()
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect.poll(() => height(0)).toBeLessThan(start)
  expect(await height(1)).toBe(start)
  // 最大行にそろえる: 本文の一番長い行（1 行）に、全部の行をそろえる
  await list.getByText("高さ").dblclick()
  await dialog.getByLabel("行数").selectOption("max")
  await dialog.getByRole("button", { name: "にそろえる", exact: true }).click()
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect.poll(() => height(0)).toBe(start)
})

test("チェックリストにすると「チェック済みを」の入力Formが出て、チェック済みの行を薄くし、先頭か最後に寄せて見せる（データの順は変えない）。寄せているときチェック済みの行はドラッグできない", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "順番")
  for (const c of ["一", "二", "三"]) await addRow(page, list, c)
  await list.getByText("順番").dblclick()
  const dialog = page.getByRole("dialog", { name: "リストの編集" })
  await expect(dialog.getByRole("group", { name: "チェック済みを" })).toHaveCount(0)
  await dialog.getByRole("switch", { name: "チェックリスト" }).click()
  const checked = dialog.getByRole("group", { name: "チェック済みを" })
  await checked.getByRole("switch", { name: "グレーアウトする" }).click()
  await checked.getByLabel("並べ替える").selectOption({ label: "最後" })
  await dialog.getByRole("button", { name: "確定" }).click()
  await list.getByRole("listitem").filter({ hasText: "一" }).getByRole("checkbox").click()
  await expect(list.getByRole("listitem")).toHaveText(["二", "三", "一"])
  await expect(list.getByRole("listitem").last()).toHaveCSS("opacity", "0.45")
  await list.getByText("順番").dblclick()
  await dialog.getByRole("group", { name: "チェック済みを" }).getByLabel("並べ替える").selectOption({ label: "先頭" })
  await expect(list.getByRole("listitem")).toHaveText(["一", "二", "三"]) // 下書きで見せる
  await dialog.getByRole("button", { name: "キャンセル" }).click()
  await expect(list.getByRole("listitem")).toHaveText(["二", "三", "一"])
  // 寄せて見せているときは、チェック済みの行はドラッグできない（チェックの無い行は動かせる）
  const rows = list.getByRole("listitem")
  const drag = async (from: number, to: number) => {
    const a = (await rows.nth(from).boundingBox())!
    const b = (await rows.nth(to).boundingBox())!
    await page.mouse.move(a.x + 40, a.y + 10)
    await page.mouse.down()
    await page.mouse.move(b.x + 40, b.y + 4, { steps: 8 })
    await expect(page.locator("[data-drop-bar]")).toHaveCount(from === 2 ? 0 : 1)
    await page.mouse.up()
  }
  await drag(2, 0)
  await expect(rows).toHaveText(["二", "三", "一"])
  await drag(1, 0)
  await expect(rows).toHaveText(["三", "二", "一"])
})

test("リストのキャプションも、箱と同じく左・中央・右に寄せられる（既定は中央。確定の前から見せる）", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "寄せ")
  const head = list.getByText("寄せ")
  await expect(head).toHaveCSS("text-align", "center")
  await head.dblclick()
  const dialog = page.getByRole("dialog", { name: "リストの編集" })
  await dialog
    .getByRole("group", { name: "キャプションの寄せ" })
    .getByRole("radio", { name: "左寄せ" })
    .check({ force: true })
  await expect(head).toHaveCSS("text-align", "left")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  await expect(head).toHaveCSS("text-align", "left")
})

test("行を押して動かすと行のドラッグになり、行の間に光る線が出て、離すとそこへ動く。別のリストへも移せる。押しただけ・ダブルクリックは行のドラッグにならない（ダブルクリックは行の編集を開く）。ハンドツールの間は行を運ばず、行の高さも変えず、紙がずれる。ダブルクリックでダイアログも開かない", async ({
  page,
}) => {
  await openFirstBook(page)
  const first = await addList(page, "左")
  for (const c of ["一", "二", "三"]) await addRow(page, first, c)
  await pickFooterMenuTool(page, "リスト")
  const paper = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  await page.mouse.click(paper.x + 520, paper.y + 120)
  const add = page.getByRole("dialog", { name: "リストの追加" })
  await add.getByLabel("キャプション", { exact: true }).fill("右")
  await add.getByRole("button", { name: "追加" }).click()
  const second = items(page).filter({ hasText: "右" })
  const rows = (list: typeof first) => list.getByRole("listitem")
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }, during?: () => Promise<void>) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await during?.()
    await page.mouse.up()
  }
  // 「三」を「一」の上半分へ: 一の前に入る（ドラッグ中は光る線が出る。紙の外のゴーストエリアに描く）
  const three = (await rows(first).nth(2).boundingBox())!
  const one = (await rows(first).nth(0).boundingBox())!
  await drag({ x: three.x + 40, y: three.y + 10 }, { x: one.x + 40, y: one.y + 4 }, async () => {
    await expect(page.locator("[data-ghost-area] [data-drop-bar]")).toBeVisible()
  })
  await expect(rows(first)).toHaveText(["三", "一", "二"])
  await expect(page.locator("[data-drop-bar]")).toHaveCount(0)
  // 「一」を右のリストへ
  const target = (await second.locator("[data-list-rows]").boundingBox())!
  const moving = (await rows(first).nth(1).boundingBox())!
  await drag({ x: moving.x + 40, y: moving.y + 10 }, { x: target.x + 40, y: target.y + 10 })
  await expect(rows(first)).toHaveText(["三", "二"])
  await expect(rows(second)).toHaveText(["一"])
  // ダブルクリックは行の編集を開く
  await rows(second).first().dblclick()
  const edit = page.getByRole("dialog", { name: "行の編集" })
  await expect(edit).toBeVisible()
  await edit.getByRole("button", { name: "キャンセル" }).click()
  await expect(edit).toBeHidden()
  // ハンドツールの間は行を運ばず、紙がずれる
  await page.mouse.move(paper.x + 400, paper.y + 600)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await pickTool(page, "ハンドツール")
  const before = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  const two = (await rows(first).nth(1).boundingBox())!
  await drag({ x: two.x + 40, y: two.y + 10 }, { x: two.x + 40, y: two.y - 60 }, async () => {
    await expect(page.locator("[data-drop-bar]")).toHaveCount(0)
  })
  await expect(rows(first)).toHaveText(["三", "二"])
  const after = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  expect(Math.round(before.y - after.y)).toBe(70)
  // 行の高さを変えるつまみも出ず、行の下の端を押してドラッグしても紙がずれる
  await expect(first.locator('[data-grip="row"]')).toHaveCount(0)
  const edge = (await rows(first).nth(0).boundingBox())!
  const height = edge.height
  await drag({ x: edge.x + 40, y: edge.y + edge.height - 2 }, { x: edge.x + 40, y: edge.y + edge.height + 40 })
  expect((await rows(first).nth(0).boundingBox())!.height).toBe(height)
  const panned = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  expect(Math.round(panned.y - after.y)).toBe(42)
  // ダブルクリックでも、行の編集もリストの設定も開かない
  // （開くなら描き直しの後なので、描き直してから無いことを見る）
  await rows(first).nth(0).dblclick()
  await afterFrames(page)
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("行をドラッグして行の並びの下の端へ寄せると、ポインタを止めていても一番下までスクロールし続け、上の端へ寄せると上へ戻る。光る線は行の並びの外に出ない", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "多い")
  for (const n of [1, 2, 3, 4, 5, 6]) await addRow(page, list, `行 ${n}`)
  const rows = list.locator("ul").locator("..")
  // 足した行が見えるようにスクロールしているので、一番上へ戻してから最初の行をつかむ
  await rows.evaluate(el => {
    el.scrollTop = 0
  })
  const at = (await rows.boundingBox())!
  const first = (await list.getByRole("listitem").first().boundingBox())!
  await page.mouse.move(first.x + 40, first.y + 10)
  await page.mouse.down()
  await page.mouse.move(at.x + 40, at.y + at.height - 2, { steps: 8 })
  // ポインタを止めたまま、行の並びの一番下まで届く
  const end = await rows.evaluate(el => el.scrollHeight - el.clientHeight)
  await expect.poll(() => rows.evaluate(el => el.scrollTop)).toBe(end)
  // 上の端の外（見出しの上）へ寄せると上へ戻る。光る線は行の並びの見えている範囲の外に出ない
  await page.mouse.move(at.x + 40, at.y - 10, { steps: 4 })
  const tops: number[] = []
  await expect
    .poll(async () => {
      tops.push((await page.locator("[data-drop-bar]").boundingBox())!.y)
      return rows.evaluate(el => el.scrollTop)
    })
    .toBe(0)
  for (const y of tops) expect(y).toBeGreaterThanOrEqual(at.y - 0.5)
  await page.mouse.up()
})

test("リストのテーマを付箋紙にすると行が黄色の付箋になって右上が折り返り、色を選ぶと台紙がそのテーマの色になる。ブックのテーマに戻すと元の見た目", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "見た目")
  await addRow(page, list, "一")
  const mount = list.locator("ul").locator("../..")
  // 行の地は、行の帯の内側に描くカード（行の最初の子の中）
  const row = list.getByRole("listitem").first()
  const card = () =>
    row.evaluate(el => {
      const c = el.firstElementChild?.firstElementChild as Element
      return { fill: getComputedStyle(c).backgroundColor, fold: getComputedStyle(c, "::after").width }
    })
  const look = async () => ({
    card: (await card()).fill,
    fold: (await card()).fold,
    mount: await mount.evaluate(el => getComputedStyle(el).backgroundColor),
  })
  const before = await look()
  expect(before.card).toBe("rgb(231, 243, 244)")
  expect(before.fold).toBe("0px")
  const dialog = page.getByRole("dialog", { name: "リストの編集" })
  await list.getByText("見た目").dblclick()
  await dialog.getByLabel("テーマ").selectOption({ label: "付箋紙" })
  await dialog.getByRole("button", { name: "色", exact: true }).click()
  await page.getByRole("dialog", { name: "色を選ぶ" }).getByRole("button", { name: "テーマの色 1" }).click()
  await page.keyboard.press("Escape")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  expect(await look()).toEqual({ card: "rgb(255, 243, 166)", fold: "10px", mount: "rgb(207, 226, 255)" })
  await list.getByText("見た目").dblclick()
  await dialog.getByLabel("テーマ").selectOption({ label: "ページのテーマ" })
  await dialog.getByRole("button", { name: "色", exact: true }).click()
  await page.getByRole("dialog", { name: "色を選ぶ" }).getByRole("button", { name: "なし" }).click()
  await page.keyboard.press("Escape")
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  expect(await look()).toEqual(before)
})

test("行の追加と編集のダイアログで、行のキャプションと本文の寄せを選べる（既定は左）", async ({ page }) => {
  await openFirstBook(page)
  const list = await addList(page, "寄せ")
  await addRow(page, list, "一", "本文")
  const row = list.getByRole("listitem").first()
  const caption = row.getByText("一")
  const body = row.getByText("本文")
  await expect(caption).toHaveCSS("text-align", "left")
  await row.dblclick()
  const dialog = page.getByRole("dialog", { name: "行の編集" })
  await dialog
    .getByRole("group", { name: "キャプションの寄せ" })
    .getByRole("radio", { name: "右寄せ" })
    .check({ force: true })
  await dialog
    .getByRole("group", { name: "本文の寄せ" })
    .getByRole("radio", { name: "中央寄せ" })
    .check({ force: true })
  await dialog.getByRole("button", { name: "確定" }).click()
  await expect(dialog).toBeHidden()
  await expect(caption).toHaveCSS("text-align", "right")
  await expect(body.locator("..")).toHaveCSS("text-align", "center")
})

test("行を押すと行だけを選び（行に選択枠）、見出しを押すとリストを選ぶ。Ctrl か Shift を押しながらのクリックで同じリストの行を 1 つずつ足し・外し、ほかの物を Ctrl+クリックすると行はリストに置き換わる。選んだ行は Delete で消える", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "買い物")
  for (const caption of ["牛乳", "卵", "パン"]) await addRow(page, list, caption)
  const rows = list.getByRole("listitem")
  await rows.nth(0).click()
  await expect(rows.nth(0)).toHaveAttribute("data-selected", "true")
  await expect(list).toHaveAttribute("data-selected", "false")
  await page.keyboard.down("ControlOrMeta")
  await rows.nth(2).click()
  await page.keyboard.up("ControlOrMeta")
  await expect(rows.nth(0)).toHaveAttribute("data-selected", "true")
  await expect(rows.nth(2)).toHaveAttribute("data-selected", "true")
  // Shift でも同じ: 押した行だけを外し・足し、間の行は選ばない
  await rows.nth(2).click({ modifiers: ["Shift"] })
  await expect(rows.nth(2)).toHaveAttribute("data-selected", "false")
  await rows.nth(2).click({ modifiers: ["Shift"] })
  await expect(rows.nth(2)).toHaveAttribute("data-selected", "true")
  await expect(rows.nth(1)).toHaveAttribute("data-selected", "false")
  // 選んだ行は Delete で消え、選択も外れる
  await page.keyboard.press("Delete")
  await expect(rows).toHaveText(["卵"])
  // 見出しを押すとリストを選ぶ
  await list.getByText("買い物").click()
  await expect(list).toHaveAttribute("data-selected", "true")
  // 行を選んで箱を Ctrl+クリックすると、リストと箱を選ぶ
  await addBox(page, 700, 450)
  const box = items(page).filter({ hasNotText: "買い物" })
  await rows.nth(0).click()
  await page.keyboard.down("ControlOrMeta")
  await box.click()
  await page.keyboard.up("ControlOrMeta")
  await expect(rows.nth(0)).toHaveAttribute("data-selected", "false")
  await expect(list).toHaveAttribute("data-selected", "true")
  await expect(box).toHaveAttribute("data-selected", "true")
})

test("行の並びと下辺の間に余白があり、そこを押すとリストが選ばれて、そのまま下のつまみで広げられる", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "買い物")
  for (const caption of ["牛乳", "卵", "パン", "米", "茶"]) await addRow(page, list, caption)
  const zoom = await zoomOf(page)
  await page.mouse.click(0, 0)
  await expect(list).toHaveAttribute("data-selected", "false")
  const box = (await list.boundingBox())!
  // 並びは下辺の手前で終わる（余白が 2px 以上ある）
  const pane = (await list.locator("ul").locator("..").boundingBox())!
  expect((box.y + box.height - (pane.y + pane.height)) / zoom).toBeGreaterThan(2)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 3 * zoom)
  await expect(list).toHaveAttribute("data-selected", "true")
  const grip = (await list.locator('[data-grip="bottom"]').boundingBox())!
  const x = grip.x + grip.width / 2
  const y = grip.y + grip.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 60 * zoom, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await list.boundingBox())!.height).toBeGreaterThan(box.height + 40 * zoom)
})

test("チェック済みを最後に寄せたリストで、チェックの無い行をチェック済みの行の上へ運んでも、チェックの無い行の並びの最後に入る。別のリストのチェック済みの行は、チェック済みの行の並びの中に入る", async ({
  page,
}) => {
  await openFirstBook(page)
  const first = await addList(page, "左")
  for (const c of ["一", "二", "三"]) await addRow(page, first, c)
  await first.getByText("左").dblclick()
  const dialog = page.getByRole("dialog", { name: "リストの編集" })
  await dialog.getByRole("switch", { name: "チェックリスト" }).click()
  await dialog.getByRole("group", { name: "チェック済みを" }).getByLabel("並べ替える").selectOption({ label: "最後" })
  await dialog.getByRole("button", { name: "確定" }).click()
  await first.getByRole("listitem").filter({ hasText: "一" }).getByRole("checkbox").click()
  const rows = first.getByRole("listitem")
  await expect(rows).toHaveText(["二", "三", "一"])
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await expect(page.locator("[data-drop-bar]")).toHaveCount(1)
    await page.mouse.up()
  }
  // 「二」を、チェック済みの「一」の上半分へ: 光る線はチェックの無い行の最後の後ろで止まり、そこに入る
  const two = (await rows.nth(0).boundingBox())!
  const done = (await rows.nth(2).boundingBox())!
  await drag({ x: two.x + 40, y: two.y + 10 }, { x: done.x + 40, y: done.y + 4 })
  await expect(rows).toHaveText(["三", "二", "一"])
  // 右のリストのチェック済みの行を、左の先頭へ運ぶと、チェック済みの行の並びの中の、ポインタの下の位置（「一」の前）に入る
  await pickFooterMenuTool(page, "リスト")
  const paper = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  await page.mouse.click(paper.x + 520, paper.y + 120)
  const add = page.getByRole("dialog", { name: "リストの追加" })
  await add.getByLabel("キャプション", { exact: true }).fill("右")
  await add.getByRole("button", { name: "追加" }).click()
  const second = items(page).filter({ hasText: "右" })
  await second.getByText("右").dblclick()
  await dialog.getByRole("switch", { name: "チェックリスト" }).click()
  await dialog.getByRole("button", { name: "確定" }).click()
  await addRow(page, second, "四")
  await second.getByRole("listitem").getByRole("checkbox").click()
  const four = (await second.getByRole("listitem").boundingBox())!
  const top = (await rows.nth(0).boundingBox())!
  await drag({ x: four.x + 60, y: four.y + 10 }, { x: top.x + 40, y: top.y + 4 })
  await expect(rows).toHaveText(["三", "二", "四", "一"])
})

test("リストの行をドラッグしている間に Escape を押すと、写しと光る線が消えて動かすのをやめる。そのまま動かして離しても並びは変わらず、行の選択は残る", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "取り消し")
  for (const c of ["一", "二", "三"]) await addRow(page, list, c)
  const rows = list.getByRole("listitem")
  const from = (await rows.nth(2).boundingBox())!
  const to = (await rows.nth(0).boundingBox())!
  await page.mouse.move(from.x + 40, from.y + 10)
  await page.mouse.down()
  await page.mouse.move(to.x + 40, to.y + 4, { steps: 8 })
  await expect(page.locator("[data-drop-bar]")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.locator("[data-drop-bar]")).toHaveCount(0)
  await expect(list.locator('[data-carried="true"]')).toHaveCount(0)
  await page.mouse.move(to.x + 42, to.y + 6, { steps: 4 })
  await afterFrames(page)
  await expect(page.locator("[data-drop-bar]")).toHaveCount(0)
  await page.mouse.up()
  await afterFrames(page)
  await expect(rows).toHaveText(["一", "二", "三"])
  await expect(rows.nth(2)).toHaveAttribute("data-selected", "true")
  // 取り消したあとも、もう一度つかめば動かせる
  await page.mouse.move(from.x + 40, from.y + 10)
  await page.mouse.down()
  await page.mouse.move(to.x + 40, to.y + 4, { steps: 8 })
  await page.mouse.up()
  await expect(rows).toHaveText(["三", "一", "二"])
})

test("行の下の端をドラッグしている間に Escape を押すと、行の高さが元に戻り、そのまま動かして離しても変わらない", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "高さの取り消し")
  await addRow(page, list, "一", "本文")
  const row = list.getByRole("listitem").first()
  const height = async () => (await row.boundingBox())!.height
  const start = await height()
  const step = 36 * (await zoomOf(page))
  const grip = (await row.locator('[data-grip="row"]').boundingBox())!
  const at = { x: grip.x + 30, y: grip.y + grip.height / 2 }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x, at.y + step, { steps: 4 })
  await expect.poll(height).toBeCloseTo(start + step, 0)
  await page.keyboard.press("Escape")
  await expect.poll(height).toBe(start)
  await page.mouse.move(at.x, at.y + step + 4, { steps: 4 })
  await page.mouse.up()
  await afterFrames(page)
  expect(await height()).toBe(start)
})

test("リストの行をドラッグしている間に AI がその行を消すと、動かすのをやめ、離したあとは文字の選択を止めない", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "消える行")
  for (const c of ["一", "二", "三"]) await addRow(page, list, c)
  const rows = list.getByRole("listitem")
  const { page: shown } = await aiView(page)
  const listId = (await list.getAttribute("data-item"))!
  const rowId = (await rows.nth(2).getAttribute("data-row"))!
  // 文字の選択を始める知らせが止められるか
  const selectionHeld = () =>
    page.evaluate(() => !document.body.dispatchEvent(new Event("selectstart", { bubbles: true, cancelable: true })))
  const from = (await rows.nth(2).boundingBox())!
  const to = (await rows.nth(0).boundingBox())!
  await page.mouse.move(from.x + 40, from.y + 10)
  await page.mouse.down()
  await page.mouse.move(to.x + 40, to.y + 4, { steps: 8 })
  await expect(page.locator("[data-drop-bar]")).toBeVisible()
  expect(await selectionHeld()).toBe(true)
  await aiWrite(page, {
    action: "@matomezu/list:row-remove",
    args: { list: listId, rows: [rowId] },
    on: { page: shown },
  })
  await expect(page.locator("[data-drop-bar]")).toHaveCount(0)
  await page.mouse.up()
  await expect(rows).toHaveText(["一", "二"])
  expect(await selectionHeld()).toBe(false)
})
