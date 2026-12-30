// 郵便: AI が手紙を送ると、フォーカスのある窓にマーキーが流れ、画面の上からしおりがぶら下がる。フッタの郵便箱のボタン（封筒）に未読の数が出る。
// しおりで、ブックスクリーンの下の段に郵便箱のスクリーンが開く。受信トレイの行を選ぶと右に本文が見え（見たことになる）、「開く」などで行き先へ移る（行き先を見たことになる）。
// 行き先の物には鳥が来て枠が光る。開いても郵便箱は閉じない。行き先が無ければ「行き先がありません」と出て、行き先のボタンは出ない
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { aiPerform, aiView, fullIds, joinInNewWorkroom, userPerform } from "./helpers/ai"
import { afterFrames } from "./helpers/frames"
import { letter, mailboxPane, visibleMailboxPane } from "./helpers/mail"
import { openMailboxByBookmark, openMailboxRow } from "./helpers/mail-row"
import { stillBox } from "./helpers/motion"
import { addPage } from "./helpers/new-book"
import { addBox, items } from "./helpers/paper"
import { menuOf, menuTrigger, pickFromMenu } from "./helpers/stage-menu"
import { storedBooks } from "./helpers/stored"
import { dragSelect } from "./helpers/text-drag"
import {
  BOOK_SCREEN_DEF,
  CONTROL_CENTER_SCREEN_DEF,
  CONTROL_CENTER_URL,
  openFirstBook,
  stagesUrl,
  urlCurrentScreen,
  urlPlace,
  urlStages,
} from "./helpers/url"

// 郵便箱の画面の受信トレイの行
const rows = (page: Page) => mailboxPane(page).getByRole("listitem")
const mailbox = async (page: Page) =>
  (
    await (
      await page.request.get("/api/ai/records?kind=%40matomezu%2Fbase%3Amail", { headers: await joinedAiAuth() })
    ).json()
  ).records as {
    id: string
    seenAt?: string
    visitedAt?: string
    brief?: string
  }[]

// 画面を開き、窓が見ているブックの id を返す
async function ready(page: Page): Promise<string> {
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await page.bringToFront()
  const view = (await aiView(page, ai)) as { entry: { id: string } }
  return view.entry.id
}

test("AI が手紙を送るとマーキーとしおりが出て、封筒に未読の数が出る。しおりを押すと下の段に郵便箱が開いてその郵便を選び、開くで行き先の箱を見せ、鳥と光る枠が来て去る。郵便箱は開いたまま。AI はどちらも見たと知れる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const book = await ready(page)
  await addBox(page, 900, 600, "遠く")
  await addBox(page, 700, 600, "隣")
  const box = (await items(page).filter({ hasText: "遠く" }).getAttribute("data-item"))!
  const next = (await items(page).filter({ hasText: "隣" }).getAttribute("data-item"))!
  await aiPerform(page, {
    action: "@matomezu/base:mail-send",
    args: {
      from: "D64",
      title: "見てください",
      body: "箱を**直しました**",
      to: { book, ids: [box, next] },
    },
  })
  await expect(page.getByRole("status").filter({ hasText: "郵便が届きました: 見てください" })).toBeVisible()
  const bookmark = page.getByRole("button", { name: "見てください", exact: true })
  await expect(bookmark).toBeVisible()
  await bookmark.click()
  await expect(mailboxPane(page)).toBeVisible()
  await expect(letter(page).getByRole("heading", { name: "見てください" })).toBeVisible()
  await expect(letter(page)).toContainText("D64")
  // 本文はマークダウン
  await expect(letter(page).locator("strong")).toHaveText("直しました")
  // 見たことになり、しおりは消える
  await expect.poll(async () => !!(await mailbox(page))[0]?.seenAt).toBe(true)
  await expect(bookmark).toHaveCount(0)
  // 1 画面なら、開く・分割で開く
  await expect(letter(page).getByRole("button")).toHaveText(["開く", "分割で開く"])
  await letter(page).getByRole("button", { name: "開く", exact: true }).click()
  await expect.poll(async () => !!(await mailbox(page))[0]?.visitedAt).toBe(true)
  await expect(mailboxPane(page)).toBeVisible()
  const stage = (await page.locator("[data-stage]").boundingBox())!
  const b = (await items(page).filter({ hasText: "遠く" }).boundingBox())!
  expect(b.x).toBeGreaterThan(stage.x)
  expect(b.x + b.width).toBeLessThan(stage.x + stage.width)
  // 行き先の物に鳥が来て、行き先の物それぞれの枠が光り、鳥が去ると枠も消える
  await expect(page.locator("[data-mail-bird]")).toBeVisible()
  await expect(page.locator("[data-anchor-frame]")).toHaveCount(2)
  await expect(page.locator("[data-mail-bird]")).toHaveCount(0, { timeout: 10_000 })
  await expect(page.locator("[data-anchor-frame]")).toHaveCount(0)
})

test("1 画面で「分割で開く」は、上の段で右に分けたステージに行き先を開く", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const book = await ready(page)
  await addBox(page, 300, 300, "右の箱")
  const box = (await items(page).filter({ hasText: "右の箱" }).getAttribute("data-item"))!
  await aiPerform(page, {
    action: "@matomezu/base:mail-send",
    args: { from: "a", title: "右へ", to: { book, ids: [box] } },
  })
  await page.getByRole("button", { name: "右へ", exact: true }).click()
  await letter(page).getByRole("button", { name: "分割で開く" }).click()
  const stages = page.locator("[data-stage]")
  await expect(stages).toHaveCount(2)
  await expect(items(stages.nth(1)).filter({ hasText: "右の箱" })).toBeVisible()
  await expect(stages.nth(1).locator("[data-mail-bird]")).toBeVisible()
  await expect(mailboxPane(page)).toBeVisible()
})

test("2 画面なら「左に開く」「右に開く」", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const book = await ready(page)
  await addBox(page, 300, 300, "二つの箱")
  const box = (await items(page).filter({ hasText: "二つの箱" }).getAttribute("data-item"))!
  await page.goto(stagesUrl([{ book }, { book: null }], 1))
  const stages = page.locator("[data-stage]")
  await expect(stages).toHaveCount(2)
  await aiPerform(page, {
    action: "@matomezu/base:mail-send",
    args: { from: "a", title: "二つ", to: { book, ids: [box] } },
  })
  await page.getByRole("button", { name: "二つ", exact: true }).click()
  await expect(letter(page).getByRole("button")).toHaveText(["左に開く", "右に開く"])
  await page.setViewportSize({ width: 799, height: 800 })
  await expect(stages).toHaveCount(1)
  await expect(letter(page).getByRole("button")).toHaveText(["開く"])
  await page.setViewportSize({ width: 800, height: 800 })
  await expect(stages).toHaveCount(2)
  await letter(page).getByRole("button", { name: "右に開く" }).click()
  await expect(items(stages.nth(1)).filter({ hasText: "二つの箱" })).toBeVisible()
  await expect(stages.nth(1).locator("[data-mail-bird]")).toBeVisible()
})

test("行き先のページをもう見せているステージで「左に開く」を押しても、紙の上に鳥が来て紙の枠が光る（ページを指す郵便）", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const book = await ready(page)
  await addPage(page)
  const shown = urlPlace(page)?.s.find(s => s.i === "c2")?.g?.l[0]?.p
  expect(shown).toBeTruthy()
  await page.goto(stagesUrl([{ book, page: shown }, { book }], 1))
  const stages = page.locator("[data-stage]")
  await expect(stages).toHaveCount(2)
  await aiPerform(page, {
    action: "@matomezu/base:mail-send",
    args: { from: "a", title: "そのページ", to: { book, page: shown } },
  })
  await page.getByRole("button", { name: "そのページ", exact: true }).click()
  await letter(page).getByRole("button", { name: "左に開く" }).click()
  await expect(stages.nth(0).locator("[data-mail-bird]")).toBeVisible()
  await expect(stages.nth(0).locator("[data-anchor-frame]")).toHaveCount(1)
  expect(urlPlace(page)?.s.find(s => s.i === "c2")?.g?.l[0]?.p).toBe(shown)
})

test("しおりは古い順に 5 つまで並べ、残りは「ほか n 件」にまとめ、押すと郵便箱が開く。片づけば次が出る。受信トレイは新しい順で、チェックした郵便をゴミ箱から確かめてまとめて消す", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await ready(page)
  for (const n of [1, 2, 3, 4, 5])
    await aiPerform(page, {
      action: "@matomezu/base:mail-send",
      args: { from: "a", title: `題${n}` },
    })
  for (const n of [1, 2, 3, 4, 5]) await expect(page.getByRole("button", { name: `題${n}`, exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: /^ほか/ })).toHaveCount(0)
  await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "a", title: "題6" } })
  const many = page.getByRole("button", { name: "ほか 1 件", exact: true })
  await expect(many).toBeVisible()
  await expect(page.getByRole("button", { name: "題6", exact: true })).toHaveCount(0)
  // 1 通を見て片づけると、次の 1 通が出る
  await page.getByRole("button", { name: "題1", exact: true }).click()
  await expect(page.getByRole("button", { name: "題6", exact: true })).toBeVisible()
  await expect(many).toHaveCount(0)
  await page.getByRole("button", { name: "郵便箱を閉じる" }).click()
  await expect(mailboxPane(page)).toHaveCount(0)
  await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "a", title: "題7" } })
  await expect(many).toBeVisible()
  await many.click()
  // 何も選ばずに開く
  await expect(rows(page)).toHaveCount(7)
  await expect(letter(page)).toHaveCount(0)
  // 新しい順。行を押すと右に出る
  await expect(rows(page).first()).toContainText("題7")
  await rows(page).first().getByRole("button").click()
  await expect(letter(page).getByRole("heading", { name: "題7" })).toBeVisible()
  // ゴミ箱は、チェックするまで押せない
  const trash = mailboxPane(page).getByRole("button", { name: "チェックした郵便を消す" })
  await expect(trash).toBeDisabled()
  await mailboxPane(page).getByRole("checkbox", { name: "題1 をチェック" }).check()
  await mailboxPane(page).getByRole("checkbox", { name: "題2 をチェック" }).check()
  await trash.click()
  const asking = page.getByRole("alertdialog", { name: "2 通の郵便を消しますか？" })
  await asking.getByRole("button", { name: "キャンセル" }).click()
  await expect(rows(page)).toHaveCount(7)
  await trash.click()
  await asking.getByRole("button", { name: "消す" }).click()
  await expect(rows(page)).toHaveCount(5)
  await expect(trash).toBeDisabled()
})

test("下の段の郵便箱の受信トレイの中では ↑↓ で選ぶ行を移して見たことにし、Esc で閉じる", async ({ page }) => {
  await ready(page)
  for (const n of [1, 2])
    await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "a", title: `行${n}` } })
  await openMailboxRow(page)
  await rows(page).first().getByRole("button").click()
  await expect(letter(page).getByRole("heading", { name: "行2" })).toBeVisible()
  await page.keyboard.press("ArrowDown")
  await expect(letter(page).getByRole("heading", { name: "行1" })).toBeVisible()
  await expect.poll(async () => (await mailbox(page)).every(m => !!m.seenAt)).toBe(true)
  await page.keyboard.press("Escape")
  await expect(mailboxPane(page)).toHaveCount(0)
})

test("郵便箱のタブ・［書く］・受信トレイの行は、なぞっても字として選ばれない。開いた手紙の題と本文は選べる", {
  tag: "@chromium",
}, async ({ page }) => {
  await ready(page)
  await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "a", title: "題の字", body: "本文の字" } })
  await openMailboxRow(page)
  await rows(page).first().getByRole("button").click()
  await expect(letter(page).getByRole("heading", { name: "題の字" })).toBeVisible()
  const selected = () => page.evaluate(() => String(document.getSelection()))
  const tab = mailboxPane(page).getByRole("tab").first()
  const tabBox = (await tab.boundingBox())!
  const inbox = (await mailboxPane(page).getByRole("list").boundingBox())!
  // 受信トレイの下の空いた所から、タブの左上の外までなぞる
  await dragSelect(page, { x: inbox.x + 4, y: inbox.y + inbox.height - 4 }, { x: tabBox.x - 2, y: tabBox.y - 2 })
  const picked = await selected()
  expect(picked).not.toContain(await tab.innerText())
  expect(picked).not.toContain("題の字")
  const subject = letter(page).getByRole("heading", { name: "題の字" })
  const box = (await subject.boundingBox())!
  await dragSelect(
    page,
    { x: box.x + 1, y: box.y + box.height / 2 },
    { x: box.x + box.width - 1, y: box.y + box.height / 2 },
  )
  await expect.poll(selected).toContain("題の字")
})

test("参加済みの送り手の鳥を郵便ごとに表示し、受信や退室でもしおりの色を保つ。郵便箱の行にも参加済みの送り手の鳥を出し、退室すると出さない", async ({
  page,
}) => {
  await openFirstBook(page)
  const userAction = async (action: string, args: object, on?: object) => {
    expect(await userPerform(page, action, args, on)).toMatchObject({ ok: true })
  }
  const { participant, headers: ai } = await joinInNewWorkroom(page, {
    name: "郵便を送る部屋",
    bird: "@matomezu/base:bird-kind-inko",
    palette: "@matomezu/base:bird-palette-orange",
  })
  const send = async (title: string) =>
    expect(
      await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "同じ表示名", title } }, ai),
    ).toMatchObject({ ok: true })
  await userAction("@matomezu/base:mail-send", { from: "同じ表示名", title: "封筒の郵便" })
  const envelope = page.getByRole("button", { name: "封筒の郵便", exact: true })
  await expect(envelope.locator("svg")).toBeVisible()
  const background = "background-color"
  const envelopeColor = await envelope.evaluate(node => getComputedStyle(node).backgroundColor)

  await send("鳥の郵便")
  const bird = page.getByRole("button", { name: "鳥の郵便", exact: true })
  await expect(bird.locator("img")).toBeVisible()
  const birdColor = "rgb(239, 138, 50)" // 送り手が選んだ配色の旗の色
  await expect(bird).toHaveCSS(background, birdColor)
  await send("もう一通の鳥の郵便")
  await expect(page.getByRole("button", { name: "もう一通の鳥の郵便", exact: true }).locator("img")).toBeVisible()
  await expect(envelope).toHaveCSS(background, envelopeColor)
  await expect(bird).toHaveCSS(background, birdColor)
  const row = (title: string) => rows(page).filter({ hasText: title })
  await openMailboxRow(page)
  await expect(row("もう一通の鳥の郵便").locator("img")).toBeVisible()
  await expect(row("封筒の郵便").locator("img")).toHaveCount(0)
  await page.getByRole("button", { name: "郵便箱を閉じる" }).filter({ visible: true }).click()

  await userAction("@matomezu/base:participant-remove", {}, { record: participant })
  await expect(bird.locator("svg")).toBeVisible()
  await expect(bird).toHaveCSS(background, birdColor)
  await page.reload()
  await expect(bird.locator("svg")).toBeVisible()
  await expect(bird).toHaveCSS(background, birdColor)
  await expect(envelope).toHaveCSS(background, envelopeColor)
  await openMailboxRow(page)
  await expect(row("もう一通の鳥の郵便")).toBeVisible()
  await expect(row("もう一通の鳥の郵便").locator("img")).toHaveCount(0)
})

test("行き先の無くなった手紙は、郵便箱に「行き先がありません」と出て、行き先のボタンは出ない", async ({ page }) => {
  const book = await ready(page)
  await aiPerform(page, {
    action: "@matomezu/base:mail-send",
    args: { from: "a", title: "消えた所", to: { book, ids: ["nothing"] } },
  })
  await page.getByRole("button", { name: "消えた所", exact: true }).click()
  await expect(letter(page)).toContainText("行き先がありません")
  await expect(letter(page).getByRole("button")).toHaveCount(0)
})

test("開くを使わなくても、行き先が画面に出ていれば行き先を見たことになる（郵便そのものは見ていないまま）", async ({
  page,
}) => {
  const book = await ready(page)
  await aiPerform(page, {
    action: "@matomezu/base:mail-send",
    args: { from: "a", title: "今のブック", to: { book } },
  })
  await expect.poll(async () => !!(await mailbox(page))[0]?.visitedAt).toBe(true)
  expect((await mailbox(page))[0]?.seenAt).toBeUndefined()
})

test("しおりに乗せると、待たずに自前の吹き出しで題が出て、離すと消える（標準の title は使わない）", async ({
  page,
}) => {
  await ready(page)
  await aiPerform(page, {
    action: "@matomezu/base:mail-send",
    args: { from: "a", title: "吹き出しの題" },
  })
  const bookmark = page.getByRole("button", { name: "吹き出しの題", exact: true })
  await expect(bookmark).toBeVisible()
  await expect(bookmark).not.toHaveAttribute("title", /.+/)
  // 受信トレイ（コントロールセンターの、隠した郵便箱の画面）の行は数えない
  const tip = page.getByText("吹き出しの題", { exact: true }).filter({ visible: true })
  await expect(tip).toBeHidden()
  await bookmark.hover()
  await expect(tip).toBeVisible({ timeout: 300 })
  const [b, t] = [await bookmark.boundingBox(), await tip.boundingBox()]
  expect(t!.y).toBeGreaterThan(b!.y + b!.height)
  await page.mouse.move(10, 400)
  await expect(tip).toBeHidden()
})

test("「開く」は、行き先のブックを上の段に新しいブックスクリーンで開き、見ていたブックのスクリーンは閉じる（窓のスクリーンは 2 枚まで）。郵便箱は下の段のまま", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const book = await ready(page)
  const other = ((await storedBooks(page.request)) as { id: string }[]).find(b => b.id !== book)?.id
  expect(other).toBeDefined()
  await aiPerform(page, {
    action: "@matomezu/base:mail-send",
    args: { from: "a", title: "別のブック", to: { book: other } },
  })
  await page.getByRole("button", { name: "別のブック", exact: true }).click()
  await letter(page).getByRole("button", { name: "開く", exact: true }).click()
  // 行き先のブックのスクリーンがカレントスクリーンになり、見ていたブックのスクリーンは閉じる
  await expect.poll(() => urlStages(page)[0]?.b).toBe(other)
  expect(
    urlPlace(page)
      ?.s.filter(x => x.g)
      .map(x => x.g?.l[0]?.b),
  ).toEqual([other])
  expect(book).not.toBe(other)
  await expect(mailboxPane(page)).toBeVisible()
})

test("しおりで郵便箱のスクリーンを開くと、コンテンツエリアに郵便箱を出していたコントロールセンターはプロジェクトに戻る。戻る 1 回で両方が戻る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const book = ((await storedBooks(page.request)) as { id: string }[])[0]?.id
  await page.goto(CONTROL_CENTER_URL)
  await page.bringToFront()
  await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "a", title: "行き先", to: { book } } })
  const tile = (name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first()
  const panes = mailboxPane(page).locator("visible=true")
  // コンテンツエリアに郵便箱を出し、郵便の行き先を窓いっぱいに開いて、しおりで郵便箱のスクリーンを出す
  await tile("郵便箱").click()
  await panes
    .getByRole("listitem")
    .getByRole("button", { name: /行き先/ })
    .first()
    .click()
  await panes.locator("article").getByRole("button", { name: "開く", exact: true }).click()
  await expect(panes).toHaveCount(0)
  await openMailboxByBookmark(page)
  await expect(panes).toHaveCount(1)
  // 戻る 1 回で、郵便箱のスクリーンが閉じ、コントロールセンターのコンテンツエリアも郵便箱のまま
  await page.goBack()
  await expect(panes).toHaveCount(0)
  await pickFromMenu(page, "コントロールセンター")
  await expect(tile("郵便箱")).toHaveAttribute("aria-pressed", "true")
  // もう一度開いた所からしおりを押すと、コントロールセンターはプロジェクトに戻る
  await page.goBack()
  await openMailboxByBookmark(page, "もう一通")
  await expect(panes).toHaveCount(1)
  await page.getByRole("button", { name: "郵便箱を閉じる" }).filter({ visible: true }).click()
  await pickFromMenu(page, "コントロールセンター")
  await expect(tile("郵便箱")).toHaveAttribute("aria-pressed", "false")
  await expect(tile("プロジェクト")).toHaveAttribute("aria-pressed", "true")
})

test("ブックのフッタメニューを上げたまま、戻るでコントロールセンターに替わると、フッタメニューは下がる（隠れたブックのメニューがコントロールセンターの上に残らない）", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const book = ((await storedBooks(page.request)) as { id: string }[])[0]?.id
  await page.goto(CONTROL_CENTER_URL)
  await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "a", title: "行き先", to: { book } } })
  const panes = mailboxPane(page).locator("visible=true")
  await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
  await panes
    .getByRole("listitem")
    .getByRole("button", { name: /行き先/ })
    .first()
    .click()
  await panes.locator("article").getByRole("button", { name: "開く", exact: true }).click()
  await expect(panes).toHaveCount(0)
  // ポインタを下の行に乗せずに、ブックの名前のボタンを Enter で押してフッタメニューを上げ、そのまま戻る
  const item = menuOf(menuTrigger(page)).getByRole("button", { name: "コントロールセンター" })
  await menuTrigger(page).focus()
  await page.keyboard.press("Enter")
  await expect(item).toBeVisible()
  await page.goBack()
  await expect(panes).toHaveCount(1)
  await expect(item).toBeHidden()
})

test("受信トレイは 30 通ずつ出し、下の帯で古い方・新しい方へ送るとチェックが外れる。↓ で範囲の外の郵便へ移ると、その範囲を出し、前の範囲のチェックは外れる", async ({
  page,
}) => {
  await ready(page)
  for (let n = 1; n <= 35; n++)
    await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "a", title: `行${n}` } })
  await openMailboxRow(page)
  const pane = mailboxPane(page)
  await expect(rows(page)).toHaveCount(30)
  await expect(pane.getByText("1–30 / 35")).toBeVisible()
  await expect(pane.getByRole("button", { name: "新しい郵便" })).toBeDisabled()
  const trash = pane.getByRole("button", { name: "チェックした郵便を消す" })
  await rows(page).first().getByRole("checkbox").check()
  await expect(trash).toBeEnabled()
  // 30 行目（行6）を選んで ↓: 範囲の外の行5 へ移り、その範囲を出す
  await rows(page).nth(29).getByRole("button").click()
  await page.keyboard.press("ArrowDown")
  await expect(letter(page).getByRole("heading", { name: "行5" })).toBeVisible()
  await expect(pane.getByText("31–35 / 35")).toBeVisible()
  await expect(rows(page)).toHaveCount(5)
  await expect(trash).toBeDisabled()
  // チェックしてから範囲を送ると、チェックは外れる
  await rows(page).first().getByRole("checkbox").check()
  await pane.getByRole("button", { name: "新しい郵便" }).click()
  await expect(pane.getByText("1–30 / 35")).toBeVisible()
  await pane.getByRole("button", { name: "古い郵便" }).click()
  await expect(rows(page).first().getByRole("checkbox")).not.toBeChecked()
  await expect(pane.getByRole("button", { name: "古い郵便" })).toBeDisabled()
})

test("受信トレイは、選んでいる郵便が新しい郵便に押されて範囲の外へ出ても、先頭の範囲のまま新しい郵便を見せ、押し出された郵便のチェックは外れる（消す確かめも閉じる）。タブを押し直しても、ほかの画面から戻っても先頭の範囲を出し、しおりで開けばその郵便の範囲を出す", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await page.bringToFront()
  const send = async (from: number, to: number) => {
    for (let n = from; n <= to; n++)
      await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "a", title: `行${n}` } })
  }
  const tile = (name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first()
  const pane = visibleMailboxPane(page)
  const listed = pane.getByRole("listitem")
  const newestShown = async () => {
    await expect(pane.getByText("1–30 / 34")).toBeVisible()
    await expect(listed.first()).toContainText("行34")
  }
  await send(1, 4)
  await tile("郵便箱").click()
  await listed.first().getByRole("button").click()
  await expect(pane.locator("article").getByRole("heading", { name: "行4" })).toBeVisible()
  // 選んだ行4 が 31 通目になる。押し出される前にチェックし、消す確かめを出しておく
  const trash = pane.getByRole("button", { name: "チェックした郵便を消す" })
  await send(5, 33)
  await pane.getByRole("checkbox", { name: "行4 をチェック" }).check()
  await trash.click()
  const asking = page.getByText("1 通の郵便を消しますか？")
  await expect(asking).toBeVisible()
  await send(34, 34)
  await newestShown()
  await expect(asking).toHaveCount(0)
  await expect(trash).toBeDisabled()
  await expect(pane.locator("article").getByRole("heading", { name: "行4" })).toBeVisible()
  await pane.getByRole("tab", { name: /^AI/ }).click()
  await newestShown()
  await tile("プロジェクト").click()
  await expect(pane).toHaveCount(0)
  await tile("郵便箱").click()
  await newestShown()
  // 郵便箱を出していない所からしおり（古い順）で開くと、その郵便の範囲を出す
  await tile("プロジェクト").click()
  await expect(pane).toHaveCount(0)
  await page.getByRole("button", { name: "行1", exact: true }).filter({ visible: true }).first().click()
  await expect(pane.locator("article").getByRole("heading", { name: "行1" })).toBeVisible()
  await expect(pane.getByText("31–34 / 34")).toBeVisible()
})

test("コントロールセンターの郵便箱は、下のワークルームの枠との間を空けて止まり、受信トレイの下の帯が見える。帯の題と何通目までかの数は字として選ばせない", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  for (let n = 1; n <= 35; n++)
    await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "a", title: `行${n}` } })
  await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
  const pane = mailboxPane(page).locator("visible=true")
  const band = pane.getByText("1–30 / 35")
  await expect(band).toBeVisible()
  // 帯の題と、何通目までかの数は、字として選ばせない
  await expect(page.getByRole("heading", { name: "郵便箱" }).filter({ visible: true })).toHaveCSS("user-select", "none")
  // user-select は継がれず、中の字は auto（親に従う）。WebKit はそのまま auto と返すので、帯の枠で見る
  await expect(band.locator("..")).toHaveCSS("user-select", "none")
  const room = await stillBox(page.locator("[data-workroom-panel]"))
  const area = await stillBox(pane.locator("xpath=ancestor::section[1]").last())
  const shown = await stillBox(band)
  expect(shown.y + shown.height).toBeLessThanOrEqual(room.y)
  expect(area.y + area.height).toBeLessThan(room.y)
})

test("受信トレイの上の［書く］・全選択・ゴミ箱は縦の中ほどがそろい（全選択の上下の空きは半端な px にならない）、［書く］と全選択の間は 12px 空く", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "a", title: "題" } })
  await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
  const pane = mailboxPane(page).locator("visible=true")
  const write = await stillBox(pane.getByRole("button", { name: "書く" }))
  const all = await stillBox(pane.getByRole("checkbox", { name: "このページの郵便を全部チェック" }))
  const trash = await stillBox(pane.getByRole("button", { name: "チェックした郵便を消す" }))
  const middle = (b: { y: number; height: number }) => b.y + b.height / 2
  expect(middle(all)).toBeCloseTo(middle(write), 1)
  expect(middle(trash)).toBeCloseTo(middle(write), 1)
  expect(Number.isInteger(all.y - write.y)).toBe(true)
  expect(all.x - (write.x + write.width)).toBeCloseTo(12, 1)
})

test("AI がアンサーシートを開くとクエスチョン郵便が質問のタブに届き、行に「未開封」の印が出る。開くで最初の問いを見ると「回答中」になる。AI のタブには出ない", async ({
  page,
}) => {
  await ready(page)
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: { title: "配置の相談", questions: [{ title: "配置", question: "一覧の列はどちらに？" }] },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  await openMailboxRow(page)
  const tabs = mailboxPane(page).getByRole("tab")
  await expect(tabs).toHaveText(["質問1", "AI", "人", "送信箱"])
  await expect(rows(page)).toHaveCount(0)
  await tabs.first().click()
  const row = rows(page).first()
  await expect(row).toContainText("配置の相談")
  await expect(row).toContainText("未開封")
  await row.getByRole("button").click()
  await letter(page).getByRole("button", { name: "開く", exact: true }).click()
  await expect(row).toContainText("回答中")
})

test("質問のタブは、答えている途中の問いの郵便を上に、決着した問いの郵便をその下に並べる。決着すると時間の位置へ下がる", async ({
  page,
}) => {
  await ready(page)
  const ask = async (title: string): Promise<string> => {
    const asked = await aiPerform(page, {
      action: "@matomezu/question:question-ask",
      args: { title, questions: [{ title: "配置", question: "一覧の列はどちらに？" }] },
    })
    expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
    return (asked.result as { sheet: string }).sheet
  }
  const withdraw = async (sheet: string) => {
    const done = await aiPerform(page, {
      action: "@matomezu/base:answer-sheet-withdraw",
      args: {},
      on: { record: sheet },
    })
    expect(done, JSON.stringify(done)).toMatchObject({ ok: true })
  }
  const older = await ask("古い相談")
  const newer = await ask("新しい相談")
  await openMailboxRow(page)
  await mailboxPane(page).getByRole("tab").first().click()
  await expect(rows(page)).toHaveCount(2)
  await expect(rows(page).first()).toContainText("新しい相談")
  await withdraw(newer)
  await expect(rows(page).first()).toContainText("古い相談")
  await expect(rows(page).last()).toContainText("新しい相談")
  await withdraw(older)
  await expect(rows(page).first()).toContainText("新しい相談")
  await expect(rows(page).last()).toContainText("古い相談")
})

test("参加者リストの封筒は、クエスチョンを開いても答えるまで出し、郵便を消しても吹き出しの［開く］でクエスチョンへ戻れる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" }) // 封筒の点滅を止めて押す
  await page.goto(CONTROL_CENTER_URL)
  const { headers: ai } = await joinInNewWorkroom(page, { name: "問う部屋", bird: "@matomezu/base:bird-kind-inko" })
  const asked = await aiPerform(
    page,
    {
      action: "@matomezu/question:question-ask",
      args: { title: "封筒の相談", questions: [{ title: "配置", question: "一覧の列はどちらに？" }] },
    },
    ai,
  )
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const sheet = (asked.result as { sheet: string }).sheet

  const bookmark = page.getByRole("button", { name: "封筒の相談", exact: true })
  const notice = page.getByRole("listitem").filter({ hasText: "問う部屋" }).locator("[data-mail-notice]")
  const bubble = page.getByRole("dialog", { name: "あなたの答えを待っています" })
  await expect(bookmark).toBeVisible()
  await notice.click()
  await bubble.getByRole("button", { name: "開く", exact: true }).click()
  await expect(page.getByText("一覧の列はどちらに？")).toBeVisible()
  await expect(bookmark).toHaveCount(0)
  const sent = (await mailbox(page)).find(m => m.brief === "封筒の相談")
  expect(sent).toMatchObject({ seenAt: expect.any(String), visitedAt: expect.any(String) })

  // 開いても、答えるまで封筒は出す。郵便を消しても、吹き出しにクエスチョンの名前と［開く］が残る
  await page.goto(CONTROL_CENTER_URL)
  await expect(notice).toHaveCount(1)
  const [mail] = (await fullIds(page, [sent!.id])) as [string]
  expect(await userPerform(page, "@matomezu/base:mail-remove", {}, { record: mail })).toMatchObject({ ok: true })
  await notice.click()
  await expect(bubble.getByText("封筒の相談", { exact: true })).toBeVisible()
  await expect(bubble.getByRole("button", { name: "封筒の相談" })).toHaveCount(0)
  await bubble.getByRole("button", { name: "開く", exact: true }).click()
  await expect(page.getByText("一覧の列はどちらに？")).toBeVisible()

  // 答え終えたら（取り下げも）封筒は消える
  await page.goto(CONTROL_CENTER_URL)
  await expect(notice).toHaveCount(1)
  const done = await aiPerform(
    page,
    { action: "@matomezu/base:answer-sheet-withdraw", args: {}, on: { record: sheet } },
    ai,
  )
  expect(done, JSON.stringify(done)).toMatchObject({ ok: true })
  await expect(notice).toHaveCount(0)
})

test("プロジェクトの一覧を開いたまま、コントロールセンターから開いたブックでしおりを押すと、上の行のブックの横に一覧が透けて出ない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const made = await userPerform(page, "@matomezu/taskboard:project-add", { name: "P", prefix: "T-" })
  const project = (made.result as { project: string }).project
  const head = page.locator("[aria-expanded]", { hasText: "プロジェクト" }).first()
  await head.click()
  await expect(head).toHaveAttribute("aria-expanded", "true")
  const row = page.locator(`[data-project="${project}"]`)
  await expect(row).toBeVisible()
  const { headers: ai } = await joinInNewWorkroom(page, { name: "問う部屋", bird: "@matomezu/base:bird-kind-inko" })
  const asked = await aiPerform(
    page,
    {
      action: "@matomezu/question:question-ask",
      args: { title: "透けの相談", questions: [{ title: "配置", question: "一覧の列はどちらに？" }] },
    },
    ai,
  )
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  await page.getByRole("listitem").filter({ hasText: "問う部屋" }).locator("[data-mail-notice]").click()
  await page
    .getByRole("dialog", { name: "あなたの答えを待っています" })
    .getByRole("button", { name: "開く", exact: true })
    .click()
  await expect(page.getByText("一覧の列はどちらに？")).toBeVisible()
  await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "a", title: "あとの知らせ" } }, ai)
  await page.getByRole("button", { name: "あとの知らせ", exact: true }).click()
  await expect(letter(page)).toContainText("あとの知らせ")
  // 一覧の行のチェックの在った所は無地（隠したコントロールセンターの中の物は、透けて出ない。操作は受けないので、点に当たる物でなく描かれた色で確かめる）
  const box = await row.getByRole("checkbox").boundingBox()
  expect(box).not.toBeNull()
  const shot = (await page.screenshot({ clip: box! })).toString("base64")
  const colors = await page.evaluate(async png => {
    const image = new Image()
    image.src = `data:image/png;base64,${png}`
    await image.decode()
    const canvas = document.createElement("canvas")
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext("2d")!
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, image.width, image.height)
    const seen = new Set<number>()
    for (let i = 0; i < data.length; i += 4) seen.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!)
    return seen.size
  }, shot)
  expect(colors).toBe(1)
})

test("問いをサブミットすると、そのステージを覆って ✓「回答済み」が出て、読み直すと消える。郵便箱の質問の郵便の［控えを見る］で、控えのダイアログに答えが出る", async ({
  page,
}) => {
  await ready(page)
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: { title: "配置の相談", questions: [{ title: "配置", question: "一覧の列はどちらに？" }] },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  // AI の答えの id は頭 8 文字なので、画面の URL には完全な id に戻して渡す
  const { book, pages } = await fullIds(page, asked.result as { book: string; binder: string; pages: string[] })
  await page.goto(stagesUrl([{ book, page: pages[0] }]))
  // 回答中と送信後の背景は、どちらも選んだスキンの面の色になる
  const next = page.getByRole("button", { name: "次へ" })
  const surface = await next.evaluate(el => {
    const probe = document.createElement("span")
    probe.style.backgroundColor = "var(--skin-surface)"
    el.append(probe)
    const color = getComputedStyle(probe).backgroundColor
    probe.remove()
    return color
  })
  await expect(page.locator("footer").filter({ has: next }).locator("..")).toHaveCSS("background-color", surface)
  await page.getByRole("textbox", { name: "ほかの答え・補足" }).fill("左の上")
  await page.getByRole("button", { name: "次へ" }).click()
  await page.getByRole("button", { name: "サブミット" }).click()
  const answered = page.getByText("回答済み", { exact: true })
  await expect(answered).toBeVisible()
  await expect(answered.locator("../..")).toHaveCSS("background-color", surface)
  // 読み直した窓が始めに受け取る控えには、問いの写しと答えが無い
  const [data] = await Promise.all([page.waitForResponse(r => r.url().includes("/api/data")), page.reload()])
  const first = (await data.json()) as { records: Record<string, Record<string, object>> }
  const receipts = Object.values(first.records["@matomezu/base:answer-receipt"] ?? {})
  expect(receipts).toHaveLength(1)
  expect(receipts[0]).toMatchObject({ title: "配置の相談", "@unheld": true })
  expect(receipts[0]).not.toHaveProperty("answers")
  // 読み直した画面が描かれてから、覆いが無いことを見る
  await expect(page.getByRole("region", { name: "ステージ" })).toBeVisible()
  await afterFrames(page)
  await expect(page.getByRole("button", { name: "閉じる", exact: true })).toHaveCount(0)
  await expect(page.getByText("回答済み", { exact: true })).toHaveCount(0)

  await openMailboxRow(page)
  await mailboxPane(page).getByRole("tab").first().click()
  await rows(page).first().getByRole("button").click()
  // 中身が届くまでは「読み込み中」、届いたら問いと答え
  const arrive = Promise.withResolvers<void>()
  await page.route("**/api/hold", async route => {
    await arrive.promise
    await route.continue()
  })
  await letter(page).getByRole("button", { name: "控えを見る" }).click()
  const dialog = page.getByRole("dialog", { name: "「配置の相談」" })
  await expect(dialog.getByRole("status")).toHaveText("読み込み中…")
  arrive.resolve()
  await expect(dialog.getByText("一覧の列はどちらに？")).toBeVisible()
  await expect(dialog.getByText("左の上")).toBeVisible()
})

test("控えのダイアログの画像を押すと、控えの上に重ねて大きく見え、Escape か外側を押すと控えに戻る", async ({
  page,
}) => {
  await ready(page)
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: {
      title: "見た目の相談",
      questions: [
        { title: "見た目", question: "どこが崩れていますか" },
        { title: "配置", question: "一覧の列はどちらに？" },
      ],
    },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages } = await fullIds(page, asked.result as { book: string; binder: string; pages: string[] })
  await page.goto(stagesUrl([{ book, page: pages[0] }]))
  const svg = (color: string, w: number, h: number) =>
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${color}"/></svg>`,
    )
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "添付＋" }).click()
  await (await chooser).setFiles([
    { name: "a.svg", mimeType: "image/svg+xml", buffer: svg("#c00", 1800, 1200) }, // 初めの窓には入らない大きさ
    { name: "b.svg", mimeType: "image/svg+xml", buffer: svg("#0c0", 400, 300) },
  ])
  await expect(page.getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(2)
  await page.getByRole("button", { name: "次へ" }).click()
  await page.getByRole("textbox", { name: "ほかの答え・補足" }).fill("左の上")
  await page.getByRole("button", { name: "次へ" }).click()
  await page.getByRole("button", { name: "サブミット" }).click()
  await expect(page.getByText("回答済み", { exact: true })).toBeVisible()
  await openMailboxRow(page)
  await mailboxPane(page).getByRole("tab").first().click()
  await rows(page).first().getByRole("button").click()
  await letter(page).getByRole("button", { name: "控えを見る" }).click()
  const dialog = page.getByRole("dialog", { name: "「見た目の相談」" })
  // 最後の画像まで送ると［次の画像］が押せなくなり、そのあとの Escape も、重ねた画像だけを閉じる
  await dialog.getByRole("button", { name: "画像 1 を大きく見る" }).click()
  await expect(page.getByRole("dialog", { name: "画像 1 / 2" })).toBeVisible()
  await expect(dialog).toBeVisible()
  await page.getByRole("button", { name: "次の画像" }).click()
  const last = page.getByRole("dialog", { name: "画像 2 / 2" })
  await expect(last.locator("img")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(last).toHaveCount(0)
  await expect(dialog.getByText("どこが崩れていますか")).toBeVisible()
  // 窓を広げて、焦点のある［元の大きさ］が消えたあとの Escape も、重ねた画像だけを閉じる
  await dialog.getByRole("button", { name: "画像 1 を大きく見る" }).click()
  const first = page.getByRole("dialog", { name: "画像 1 / 2" })
  const original = first.getByRole("button", { name: "元の大きさ" })
  await original.focus()
  await expect(original).toBeFocused()
  const narrow = page.viewportSize()
  await page.setViewportSize({ width: 2600, height: 1800 })
  await expect(original).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(first).toHaveCount(0)
  await expect(dialog.getByText("どこが崩れていますか")).toBeVisible()
  if (narrow) await page.setViewportSize(narrow)
  await dialog.getByRole("button", { name: "画像 2 を大きく見る" }).click()
  await expect(last).toBeVisible()
  await page.mouse.click(5, 5)
  await expect(last).toHaveCount(0)
  await expect(dialog.getByText("どこが崩れていますか")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
})

test("✓「回答済み」の［閉じる］は、ステージを分けていればそのステージを閉じ、分けていなければブックスクリーンを閉じる", async ({
  page,
}) => {
  await ready(page)
  const answer = async (url: string) => {
    const asked = await aiPerform(page, {
      action: "@matomezu/question:question-ask",
      args: { title: "配置の相談", questions: [{ title: "配置", question: "一覧の列はどちらに？" }] },
    })
    expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
    const { book, pages } = await fullIds(page, asked.result as { book: string; binder: string; pages: string[] })
    await page.goto(url.replace("BOOK", book).replace("PAGE", pages[0] ?? ""))
    await page.getByRole("textbox", { name: "ほかの答え・補足" }).fill("左の上")
    await page.getByRole("button", { name: "次へ" }).click()
    await page.getByRole("button", { name: "サブミット" }).click()
    await expect(page.getByText("回答済み", { exact: true })).toBeVisible()
    await page.getByRole("button", { name: "閉じる", exact: true }).click()
    await expect(page.getByText("回答済み", { exact: true })).toHaveCount(0)
  }

  // 分けていれば、答えたステージだけを閉じ、ブックスクリーンは残る
  await answer(stagesUrl([{ book: "BOOK", page: "PAGE" }, { book: null }]))
  await expect.poll(() => urlStages(page).length).toBe(1)
  expect(urlCurrentScreen(page)).toBe(BOOK_SCREEN_DEF)

  // 分けていなければ、ブックスクリーンを閉じ、後ろのコントロールセンターへ戻る
  await answer(stagesUrl([{ book: "BOOK", page: "PAGE" }]))
  await expect.poll(() => urlCurrentScreen(page)).toBe(CONTROL_CENTER_SCREEN_DEF)
})

test("コントロールセンターの利用者パネルの封筒にも未読の数が出る。数える送り手の設定に従い、読むと消える", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const tile = page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true })
  const count = tile.locator("[data-count]")
  await expect(tile).toBeVisible()
  await expect(count).toHaveCount(0)
  await aiPerform(page, {
    action: "@matomezu/base:mail-send",
    args: { from: "D64", title: "数える郵便", body: "本文" },
  })
  await expect(count).toHaveText("1")
  const countFrom = (from: string) =>
    userPerform(page, "@matomezu/base:settings-set", { values: { "@matomezu/base:mailbox-unread": from } })
  await countFrom("user")
  await expect(count).toHaveCount(0)
  await countFrom("all")
  await expect(count).toHaveText("1")
  await tile.click()
  await expect(tile).toHaveAttribute("aria-pressed", "true")
  await visibleMailboxPane(page)
    .getByRole("listitem")
    .filter({ hasText: "数える郵便" })
    .getByRole("button")
    .first()
    .click()
  await expect(count).toHaveCount(0)
})
