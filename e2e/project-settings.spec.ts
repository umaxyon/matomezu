// プロジェクト設定: ボードの歯車で開き、レーンの名前を直し、完了と作業中のスイッチ（同じレーンには片方だけ）を切り替え、未分類を表示すると、保存でボードに出る。「件数を表示する」を切ると、レーンのタイトル帯に数が出ない。名前が重なる間は保存できない。全般の「優先度を出す」「チケットボリュームを出す」を切ると、チケットカードに優先度・チケットボリュームが出ない
import { readFileSync } from "node:fs"
import { expect, type Page, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { storedRecords } from "./helpers/stored"
import { addProject } from "./helpers/taskboard"
import { CONTROL_CENTER_URL } from "./helpers/url"

const PROJECT = "@matomezu/taskboard:project"

test("ボードの歯車でプロジェクト設定を開き、レーンを直して保存するとボードに出る", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<{ id: string }>(page.request, PROJECT)).length === 0) await addProject(page)
  const first = (await storedRecords<{ id: string }>(page.request, PROJECT))[0]!
  const board = page.locator(`[data-board="${first.id}"]`)
  await board.getByRole("button", { name: "プロジェクト設定" }).click()
  const dialog = page.getByRole("dialog", { name: "プロジェクト設定" })
  await dialog.getByRole("tab", { name: "レーン" }).click()

  // 名前はラベルで、鉛筆を押すと入力Formになる（Enter で終える）。名前が重なる間は保存できず、知らせが出る
  const pencils = dialog.getByRole("button", { name: "名前を編集" })
  const name = dialog.getByRole("textbox", { name: "レーン名" })
  await expect(name).toHaveCount(0)
  await pencils.nth(0).click()
  const firstName = await name.inputValue()
  await name.press("Enter")
  await expect(name).toHaveCount(0)
  await pencils.nth(1).click()
  await name.fill(firstName)
  await expect(dialog.getByText("名前が重なっています")).toBeVisible()
  await expect(dialog.getByRole("button", { name: "保存" })).toBeDisabled()

  await name.fill("見直し")
  await name.press("Enter")
  await expect(dialog.locator('[title="見直し"]')).toBeVisible()
  // Esc は直す前の名前に戻して終える（ダイアログは閉じない）
  await dialog.locator('[title="見直し"]').locator("xpath=..").getByRole("button", { name: "名前を編集" }).click()
  await name.fill("取りやめ")
  await name.press("Escape")
  await expect(name).toHaveCount(0)
  await expect(dialog.locator('[title="見直し"]')).toBeVisible()
  await expect(dialog.locator('[title="取りやめ"]')).toHaveCount(0)
  // 完了のレーンは、選んだレーンのプロンプトの上のスイッチで決める（最初のプロジェクトには完了のレーンがある）。
  // ほかのレーンが完了のレーンなら確かめる: やめると変わらず、変更すると移る。切ると完了のレーンは無し
  const doneSwitch = dialog.getByRole("switch", { name: "完了レーンにする" })
  const workingSwitch = dialog.getByRole("switch", { name: "作業中レーンにする" })
  await dialog.locator('[title="見直し"]').click()
  // 最初のプロジェクトの作業中のレーンなら、先に作業中のスイッチを切る（作業中の間は完了にできない）
  if (await workingSwitch.isChecked()) {
    await expect(doneSwitch).toBeDisabled()
    await workingSwitch.click()
  }
  await expect(doneSwitch).not.toBeChecked()
  await doneSwitch.click()
  const confirm = page.getByRole("alertdialog", { name: /^完了レーンに「.+」が設定されています。変更しますか？$/ })
  await confirm.getByRole("button", { name: "やめる" }).click()
  await expect(confirm).toHaveCount(0)
  await expect(doneSwitch).not.toBeChecked()
  await doneSwitch.click()
  await confirm.getByRole("button", { name: "変更する" }).click()
  await expect(doneSwitch).toBeChecked()
  await doneSwitch.click()
  await expect(doneSwitch).not.toBeChecked()
  await doneSwitch.click()
  await expect(doneSwitch).toBeChecked()
  // 作業中のスイッチ: 同じレーンを完了と作業中の両方にはできず、片方が入っている間はもう片方を押せない
  await expect(workingSwitch).toBeDisabled()
  await doneSwitch.click()
  await expect(doneSwitch).not.toBeChecked()
  await workingSwitch.click()
  await expect(workingSwitch).toBeChecked()
  await expect(doneSwitch).toBeDisabled()
  // 作業中のレーンもプロジェクトに 1 つ: ほかのレーンに付けると確かめ、変更すると前のレーンのスイッチが切れる
  await dialog.locator(`[title="${firstName}"]`).click()
  await expect(workingSwitch).not.toBeChecked()
  await workingSwitch.click()
  await page
    .getByRole("alertdialog", { name: "作業中レーンに「見直し」が設定されています。変更しますか？" })
    .getByRole("button", { name: "変更する" })
    .click()
  await expect(workingSwitch).toBeChecked()
  await dialog.locator('[title="見直し"]').click()
  await expect(workingSwitch).not.toBeChecked()
  await doneSwitch.click()
  await expect(doneSwitch).toBeChecked()
  await dialog.getByRole("switch", { name: "未分類を表示する" }).click()
  await expect(dialog.getByText("未分類", { exact: true })).toBeVisible()
  await dialog.getByRole("button", { name: "保存" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(board.getByText("見直し", { exact: true })).toBeVisible()
  await expect(board.getByText("未分類", { exact: true })).toBeVisible()
  // 「件数を表示する」（入っている）を切ると、レーンのタイトル帯に数が出ない
  await expect(board.locator("[data-lane-count]").first()).toBeVisible()
  await board.getByRole("button", { name: "プロジェクト設定" }).click()
  await dialog.getByRole("tab", { name: "レーン" }).click()
  const countSwitch = dialog.getByRole("switch", { name: "件数を表示する" })
  await expect(countSwitch).toBeChecked()
  await countSwitch.click()
  await dialog.getByRole("button", { name: "保存" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(board.locator("[data-lane-count]")).toHaveCount(0)
})

test("プロジェクト設定でチケットサイズを変えると、ボードのチケットカードの大きさが変わる（レーンは継承か、自分のサイズ）", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<{ id: string }>(page.request, PROJECT)).length === 0) await addProject(page)
  const first = (await storedRecords<{ id: string }>(page.request, PROJECT))[0] as unknown as {
    id: string
    lanes: { kind: string; id?: string; name?: string }[]
  }
  const lane = first.lanes.find(l => l.kind === "lane")!
  await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: first.id, name: "大きさを見る", lane: lane.id },
  })
  const board = page.locator(`[data-board="${first.id}"]`)
  const card = board.locator("[data-card]").filter({ hasText: "大きさを見る" })
  const dialog = page.getByRole("dialog", { name: "プロジェクト設定" })

  // 初期値は L。全般で M にすると、継承のレーンのカードが M になる
  await expect(card).toHaveAttribute("data-size", "large")
  await board.getByRole("button", { name: "プロジェクト設定" }).click()
  await dialog.getByTitle("中: 題を 1 行で").click()
  await dialog.getByRole("button", { name: "保存" }).click()
  await expect(card).toHaveAttribute("data-size", "medium")

  // レーンで S にすると、そのレーンのカードは S になる
  await board.getByRole("button", { name: "プロジェクト設定" }).click()
  await dialog.getByRole("tab", { name: "レーン" }).click()
  await dialog.locator(`[title="${lane.name}"]`).click()
  await dialog.locator(`label[title="小: 番号と題の 1 行"]:visible`).click()
  await dialog.getByRole("button", { name: "保存" }).click()
  await expect(card).toHaveAttribute("data-size", "small")
})

test("プロジェクト設定の全般で、プレフィクスの入力とチケットサイズの枠は中身の幅で、名前の入力より狭い", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<{ id: string }>(page.request, PROJECT)).length === 0) await addProject(page)
  const first = (await storedRecords<{ id: string }>(page.request, PROJECT))[0]!
  await page.locator(`[data-board="${first.id}"]`).getByRole("button", { name: "プロジェクト設定" }).click()
  const dialog = page.getByRole("dialog", { name: "プロジェクト設定" })
  const width = async (locator: ReturnType<Page["locator"]>) => (await locator.boundingBox())!.width
  const nameWidth = await width(dialog.getByRole("textbox", { name: "プロジェクト名" }))
  expect(await width(dialog.getByRole("textbox", { name: "タスクプレフィクス" }))).toBeLessThan(nameWidth * 0.8)
  expect(await width(dialog.getByRole("group", { name: "チケットサイズ" }))).toBeLessThan(nameWidth * 0.4)
})

test("プロジェクト設定のタグ・レーンは、中身が少ないとスクロールバーが出ず、増えると一覧だけがスクロールする（追加ボタンは一覧の上）", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<{ id: string }>(page.request, PROJECT)).length === 0) await addProject(page)
  const first = (await storedRecords<{ id: string }>(page.request, PROJECT))[0]!
  await page.locator(`[data-board="${first.id}"]`).getByRole("button", { name: "プロジェクト設定" }).click()
  const dialog = page.getByRole("dialog", { name: "プロジェクト設定" })
  const scrolls = (tab: string) =>
    dialog.getByRole("tabpanel", { name: tab }).evaluate(el => el.scrollHeight > el.clientHeight)
  for (const [tab, add] of [
    ["チケットタグ", "タグ追加"],
    ["レーン", "レーン追加"],
  ] as const) {
    await dialog.getByRole("tab", { name: tab }).click()
    expect(await scrolls(tab)).toBe(false)
    const button = dialog.getByRole("button", { name: add })
    const list = button.locator("xpath=../following-sibling::*[1]")
    const listTop = (await list.boundingBox())!.y
    expect((await button.boundingBox())!.y).toBeLessThan(listTop)
    for (let i = 0; i < 14; i++) {
      await button.click()
      const input = dialog.getByRole("textbox", { name: tab === "レーン" ? "レーン名" : "タグ名" })
      await input.fill(`many${i}`)
    }
    expect(await scrolls(tab)).toBe(false)
    expect(await list.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
    await expect(button).toBeInViewport()
  }
})

test("プロジェクト設定で追加した行の名前は、1 文字ずつ打っても入力Formのままで、離れるとラベルになる", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<{ id: string }>(page.request, PROJECT)).length === 0) await addProject(page)
  const first = (await storedRecords<{ id: string }>(page.request, PROJECT))[0]!
  await page.locator(`[data-board="${first.id}"]`).getByRole("button", { name: "プロジェクト設定" }).click()
  const dialog = page.getByRole("dialog", { name: "プロジェクト設定" })
  for (const [tab, add, field] of [
    ["チケットタグ", "タグ追加", "タグ名"],
    ["レーン", "レーン追加", "レーン名"],
  ] as const) {
    await dialog.getByRole("tab", { name: tab }).click()
    await dialog.getByRole("button", { name: add }).click()
    const input = dialog.getByRole("textbox", { name: field })
    await input.pressSequentially("abc")
    await expect(input).toHaveValue("abc")
    await input.press("Enter")
    await expect(dialog.getByRole("textbox", { name: field })).toHaveCount(0)
    await expect(dialog.getByText("abc", { exact: true }).locator("visible=true")).toHaveCount(1)
  }
})

test("プロジェクト設定のタグ・レーンの名前は、幅の上限（全角の字は 1.6、ほかは 1 で 16）を超えて打てない", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<{ id: string }>(page.request, PROJECT)).length === 0) await addProject(page)
  const first = (await storedRecords<{ id: string }>(page.request, PROJECT))[0]!
  await page.locator(`[data-board="${first.id}"]`).getByRole("button", { name: "プロジェクト設定" }).click()
  const dialog = page.getByRole("dialog", { name: "プロジェクト設定" })
  for (const [tab, add, field] of [
    ["チケットタグ", "タグ追加", "タグ名"],
    ["レーン", "レーン追加", "レーン名"],
  ] as const) {
    await dialog.getByRole("tab", { name: tab }).click()
    await dialog.getByRole("button", { name: add }).click()
    const input = dialog.getByRole("textbox", { name: field })
    await input.fill("あいうえおかきくけこさ")
    await expect(input).toHaveValue("あいうえおかきくけこ")
    await input.fill("abcdefghijklmnopq")
    await expect(input).toHaveValue("abcdefghijklmnop")
    await input.fill("abcdあいうえおかきく")
    await expect(input).toHaveValue("abcdあいうえおかき")
    await input.press("Escape")
  }
})

test("全般の「優先度を出す」「規模を出す」を切って保存すると、チケットカードの右下に優先度もチケットボリュームも出ない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<{ id: string }>(page.request, PROJECT)).length === 0) await addProject(page)
  const first = (await storedRecords<{ id: string }>(page.request, PROJECT))[0] as unknown as {
    id: string
    doneLane?: string
    lanes: { kind: string; id?: string; cardSize?: string }[]
  }
  // 優先度とチケットボリュームの印は small のカードには出ないので、完了でない、large か medium か継承のレーンに置く
  const lane = first.lanes.find(l => l.kind === "lane" && l.id !== first.doneLane && l.cardSize !== "small")!
  const added = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: first.id, name: "優先度の確かめ", lane: lane.id, volume: "m" },
  })
  expect(added.ok).toBe(true)
  const board = page.locator(`[data-board="${first.id}"]`)
  const card = board.locator("[data-card]", { hasText: "優先度の確かめ" })
  await expect(card.getByTitle(/^優先度/)).toBeVisible()
  await expect(card.getByTitle("規模 M")).toBeVisible()
  await board.getByRole("button", { name: "プロジェクト設定" }).click()
  const dialog = page.getByRole("dialog", { name: "プロジェクト設定" })
  const shows = dialog.getByRole("switch", { name: "優先度を出す" })
  await expect(shows).toBeChecked()
  await shows.click()
  const volume = dialog.getByRole("switch", { name: "規模を出す" })
  await expect(volume).toBeChecked()
  await volume.click()
  await dialog.getByRole("button", { name: "保存" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(card).toBeVisible()
  await expect(card.getByTitle(/^優先度/)).toHaveCount(0)
  await expect(card.getByTitle(/^規模/)).toHaveCount(0)
})

// 全般のタブの末尾の［エクスポート］は、確かめを挟まずに「プロジェクト名-日付.zip」のプロジェクトアーカイブを落とす
test("全般のタブの［エクスポート］で、プロジェクトアーカイブの zip が落ちる", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<{ id: string }>(page.request, PROJECT)).length === 0) await addProject(page)
  const first = (await storedRecords<{ id: string; name: string }>(page.request, PROJECT))[0]!
  await page.locator(`[data-board="${first.id}"]`).getByRole("button", { name: "プロジェクト設定" }).click()
  const dialog = page.getByRole("dialog", { name: "プロジェクト設定" })
  await expect(dialog.getByText("チケット・ストーリー・履歴・ワーカーブックを 1 つのファイルに")).toBeVisible()
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: "エクスポート" }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(new RegExp(`^${first.name}-\\d{4}-\\d{2}-\\d{2}\\.zip$`))
  const file = await download.path()
  const head = readFileSync(file).subarray(0, 2).toString()
  expect(head).toBe("PK")
  await expect(dialog).toBeVisible()
})

// 作っている間は、ボタンの下に進み具合の棒を出す。失敗したら、何も落とさず、棒の代わりに訳を出す
test("プロジェクトのエクスポートは、進み具合の棒を出し、失敗したら何も落とさずに訳を出す", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<{ id: string }>(page.request, PROJECT)).length === 0) await addProject(page)
  const first = (await storedRecords<{ id: string }>(page.request, PROJECT))[0]!
  await page.locator(`[data-board="${first.id}"]`).getByRole("button", { name: "プロジェクト設定" }).click()
  const dialog = page.getByRole("dialog", { name: "プロジェクト設定" })
  let refuse = () => {}
  const refused = new Promise<void>(resolve => {
    refuse = resolve
  })
  await page.route("**/api/archive?*", async route => {
    await refused
    await route.fulfill({ status: 200, body: '{"step":"exporting","percent":40}\n{"ok":false,"error":"refused"}\n' })
  })
  let downloads = 0
  page.on("download", () => downloads++)
  const button = dialog.getByRole("button", { name: "エクスポート" })
  await button.click()
  await expect(dialog.getByRole("progressbar", { name: "エクスポートしています" })).toBeInViewport({ ratio: 1 })
  await expect(button).toBeDisabled()
  refuse()
  await expect(dialog.getByText("エクスポートできませんでした")).toBeInViewport({ ratio: 1 })
  await expect(dialog.getByRole("progressbar")).toHaveCount(0)
  await expect(button).toBeEnabled()
  expect(downloads).toBe(0)
})

// 入力Form の補助のボタンの並びは窓の上に重ねて置くので、ダイアログの中をスクロールして入力Form が隠れたら見せない。
// 戻すと入力Form の右の端にまた出て、押すと補助が開く。開いた補助は、入力Form が隠れたら閉じる
test("プロジェクト設定の中をスクロールしてプロジェクト名が隠れると絵文字のボタンが見えず、戻すと押せて絵文字パネルが開き、また隠れるとパネルは閉じる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<{ id: string }>(page.request, PROJECT)).length === 0) await addProject(page)
  const first = (await storedRecords<{ id: string }>(page.request, PROJECT))[0]!
  await page.locator(`[data-board="${first.id}"]`).getByRole("button", { name: "プロジェクト設定" }).click()
  const dialog = page.getByRole("dialog", { name: "プロジェクト設定" })
  const field = dialog.getByRole("textbox", { name: "プロジェクト名" })
  const button = dialog.getByRole("button", { name: "絵文字", exact: true })
  // translate のあるダイアログ（窓に重ねて置く並びは、そのダイアログを基準に置かれる）
  await dialog.evaluate(d => {
    ;(d as HTMLElement).style.translate = "60px 30px"
  })
  // 開いたときに焦点が入っていれば、一度外して入り直し、translate を足した後で並びを出す
  await field.click()
  await field.blur()
  await expect(button).toHaveCount(0)
  await field.click()
  // 並びは入力Form の右の端の少し内側の縦の真ん中
  const sits = async () => {
    const f = (await field.boundingBox())!
    const b = (await button.boundingBox())!
    expect(b.x + b.width).toBeLessThan(f.x + f.width)
    expect(b.x + b.width).toBeGreaterThan(f.x + f.width - 10)
    expect(b.y + b.height / 2).toBeCloseTo(f.y + f.height / 2, 0)
  }
  await expect(button).toBeVisible()
  await sits()
  // 入力Form のスクロールする祖先を低くして、下までスクロールする（窓の大きさに依らず入力Form が隠れるように）
  const scrollTo = (end: boolean) =>
    field.evaluate((f, end) => {
      let el = f.parentElement
      while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement
      if (!el) throw new Error("スクロールする祖先が無い")
      el.style.maxHeight = "120px"
      el.scrollTop = end ? el.scrollHeight : 0
    }, end)
  await scrollTo(true)
  await expect(field).toBeFocused()
  await expect(button).toBeHidden()
  await scrollTo(false)
  await expect(button).toBeVisible()
  await sits()
  await button.click()
  const panel = page.getByRole("dialog", { name: "絵文字" })
  await expect(panel).toBeVisible()
  await expect(button).toBeVisible()
  // 開いた絵文字パネルは、入力Form がスクロールで隠れたら閉じ、焦点は入力Form に戻る
  await scrollTo(true)
  await expect(panel).toHaveCount(0)
  await expect(field).toBeFocused()
})
