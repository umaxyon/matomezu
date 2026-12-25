// ツアー: AI が問いに付けたツアーを、問いの下のボタンから見る。スポットごとに、指す物の所だけ幕を抜いて枠で囲み、そばに吹き出しを出す。
// ブックの中の場所を指すスポットは、そのページを開いて見せる。× と Escape は「ツアーを終えますか？」と聞き、開始前の場所に戻れる
import type { Page } from "@playwright/test"
import { expect, joinedAiAuth, test } from "./fixtures"
import { aiPerform, aiView, fullIds, userPerform } from "./helpers/ai"
import { afterFrames } from "./helpers/frames"
import { letter, mailboxPane } from "./helpers/mail"
import { openMailboxRow } from "./helpers/mail-row"
import { addBox, items } from "./helpers/paper"
import { storedBooks, storedRecords } from "./helpers/stored"
import {
  bookScreen,
  CONTROL_CENTER_URL,
  controlCenterScreen,
  openFirstBook,
  placeUrl,
  stagesUrl,
  urlPlace,
  urlStages,
} from "./helpers/url"

test("問いの［ツアーで見る］で、箱（幕を抜いて囲む）・元に戻すのボタン（フッタメニューを開いて囲む）・文だけのスポットを順に見せ、← → で進み戻り、Escape で聞いて開始前の問いに戻る。［終わる］でも戻る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await aiView(page, ai)
  await addBox(page, 500, 400, "見どころ")
  const box = (await items(page).filter({ hasText: "見どころ" }).getAttribute("data-item"))!
  const view = (await (await page.request.get("/api/ai/view", { headers: ai })).json()) as {
    entry: { id: string }
    page: string
  }
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: {
      title: "見どころの相談",
      questions: [
        {
          title: "見どころの問い",
          question: "この箱で良いですか",
          tour: [
            { text: "ここが見どころです", book: view.entry.id, page: view.page, ids: [box] },
            { text: "ここから元に戻せます", landmark: "@matomezu/base:undo-redo" },
            { text: "最後のひとことです" },
          ],
        },
      ],
    },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages } = (await fullIds(page, asked.result)) as { book: string; pages: string[] }
  await page.goto(stagesUrl([{ book, page: pages[0] }]))
  const title = page.getByRole("heading", { name: "見どころの問い" })
  await expect(title).toBeVisible()

  await page.getByRole("button", { name: /ツアーで見る\s*3 スポット/ }).click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  const missing = tour.getByText("（指す物は今の画面に出ていません）")
  await expect(tour.getByText("ここが見どころです")).toBeVisible()
  await expect(tour.getByText("1 / 3")).toBeVisible()
  await expect(items(page).filter({ hasText: "見どころ" })).toBeVisible()
  await expect(missing).toHaveCount(0)
  await expect(title).toHaveCount(0)
  // 抜いた所（吹き出しの前の枠）が、箱を囲む
  const boxRect = async () => (await items(page).filter({ hasText: "見どころ" }).boundingBox())!
  const holeRect = async () => (await tour.locator(":scope > div").first().boundingBox())!
  await expect
    .poll(async () => {
      const [b, h] = [await boxRect(), await holeRect()]
      return h.x <= b.x && h.y <= b.y && h.x + h.width >= b.x + b.width && h.y + h.height >= b.y + b.height
    })
    .toBe(true)
  await page.screenshot({ path: "test-results/tour-1.png" })
  // 吹き出しの文（焦点を取らない所）を押しても、キーは後ろのステージに渡らない（箱を消さない）
  await tour.getByText("ここが見どころです").click()
  expect(await page.evaluate(() => document.activeElement?.closest("[data-key-stop]") !== null)).toBe(true)
  await page.keyboard.press("Delete")
  await page.keyboard.press("Backspace")
  await expect(tour.getByText("1 / 3")).toBeVisible()
  await expect(items(page).filter({ hasText: "見どころ" })).toBeVisible()

  await page.keyboard.press("ArrowRight")
  await expect(tour.getByText("ここから元に戻せます")).toBeVisible()
  await expect(tour.getByText("2 / 3")).toBeVisible()
  // 元に戻すのボタンはフッタメニューの中にあるので、その間はメニューを開いたままにして指す
  await expect(missing).toHaveCount(0)
  const undo = page.getByRole("button", { name: "元に戻す", exact: true })
  await expect
    .poll(async () => {
      const [b, h] = [(await undo.boundingBox())!, await holeRect()]
      return h.x <= b.x && h.y <= b.y && h.x + h.width >= b.x + b.width && h.y + h.height >= b.y + b.height
    })
    .toBe(true)
  await page.screenshot({ path: "test-results/tour-2.png" })

  await tour.getByRole("button", { name: "次へ" }).click()
  await expect(tour.getByText("最後のひとことです")).toBeVisible()
  await expect(tour.getByRole("button", { name: "終わる" })).toBeVisible()
  await expect(undo).toBeHidden()
  await page.keyboard.press("ArrowLeft")
  await expect(tour.getByText("2 / 3")).toBeVisible()
  // ［前へ］で最初に戻り、［前へ］が押せなくなっても、キーはツアーが引く（→ で次へ）
  await tour.getByRole("button", { name: "前へ" }).click()
  await expect(tour.getByText("1 / 3")).toBeVisible()
  await page.keyboard.press("ArrowRight")
  await expect(tour.getByText("2 / 3")).toBeVisible()

  await page.keyboard.press("Escape")
  const ask = page.getByRole("alertdialog", { name: "ツアーを終えますか？" })
  await expect(ask).toBeVisible()
  await page.screenshot({ path: "test-results/tour-3.png" })
  await ask.getByRole("button", { name: "続ける" }).click()
  await expect(ask).toHaveCount(0)
  await expect(tour.getByText("2 / 3")).toBeVisible()
  // 確かめを閉じたあとも、キーはツアーが引く
  await page.keyboard.press("ArrowLeft")
  await expect(tour.getByText("1 / 3")).toBeVisible()
  await page.keyboard.press("Escape")
  await ask.getByRole("button", { name: "開始前の場所に戻る" }).click()
  await expect(tour).toHaveCount(0)
  await expect(title).toBeVisible()

  // 最後のスポットの［終わる］も、開始前の問いに戻る（最初のスポットは箱のページを開く）
  await page.getByRole("button", { name: /ツアーで見る\s*3 スポット/ }).click()
  await expect(title).toHaveCount(0)
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("ArrowRight")
  await tour.getByRole("button", { name: "終わる" }).click()
  await expect(tour).toHaveCount(0)
  await expect(title).toBeVisible()
})

test("AI が郵便で送ったツアーを、郵便箱の［ツアーで見る］で見て、最後まで見て終えると、終わり方が郵便に残る。もう一度見直せる。side を言えば、左には最近見ていたブックの物", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await aiView(page, ai)
  await addBox(page, 500, 400, "見どころ")
  const box = (await items(page).filter({ hasText: "見どころ" }).getAttribute("data-item"))!
  const view = (await (await page.request.get("/api/ai/view", { headers: ai })).json()) as {
    entry: { id: string }
    page: string
  }
  const sent = await aiPerform(page, {
    action: "@matomezu/tour:tour-offer",
    args: {
      title: "見どころの案内",
      spots: [
        { text: "ここが見どころです", book: view.entry.id, page: view.page, ids: [box], side: "right" },
        { text: "以上です" },
      ],
    },
  })
  expect(sent, JSON.stringify(sent)).toMatchObject({ ok: true })
  await openMailboxRow(page)
  await mailboxPane(page).getByRole("listitem").first().getByRole("button").click()
  await expect(letter(page).getByRole("heading", { name: "見どころの案内" })).toBeVisible()
  const take = mailboxPane(page).getByRole("button", { name: "ツアーで見る（2 スポット）" })
  await page.screenshot({ path: "test-results/tour-mail-1.png" })
  await take.click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  await expect(tour.getByText("ここが見どころです")).toBeVisible()
  // 分けたツアーをステージの無い郵便箱から始めると、左には最近見ていたブックスクリーンの物（同じ箱のページ）を開く
  await expect(items(page).filter({ hasText: "見どころ", visible: true })).toHaveCount(2)
  await page.keyboard.press("ArrowRight")
  await tour.getByRole("button", { name: "終わる" }).click()
  await expect(tour).toHaveCount(0)
  // 郵便箱は開いたまま、選んだ郵便に終わり方が出る
  await expect(mailboxPane(page).getByText("最後まで見ました")).toBeVisible()
  await page.screenshot({ path: "test-results/tour-mail-2.png" })
  await expect(take).toBeEnabled()
})

test("ツアーは始めたスクリーンに触らず一時スクリーンで見せ、side を言えば左右に分ける。［終わる］で閉じて元のまま戻り、裏のスクリーンも残る。留まればふつうのスクリーンになり、ブラウザの戻るで開始前に戻る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await aiView(page, ai)
  await addBox(page, 500, 400, "見どころ")
  const box = (await items(page).filter({ hasText: "見どころ" }).getAttribute("data-item"))!
  const view = (await (await page.request.get("/api/ai/view", { headers: ai })).json()) as {
    entry: { id: string }
    page: string
  }
  const ask = (title: string, tour: unknown[]) =>
    aiPerform(page, {
      action: "@matomezu/question:question-ask",
      args: { title, questions: [{ title: "分けた問い", question: "並べて見ますか", tour }] },
    })
  // 問いを置くワーカーブックは、問いを 1 つ作ってから分かる
  const made = await ask("下見の相談", [{ text: "下見", book: view.entry.id }])
  expect(made, JSON.stringify(made)).toMatchObject({ ok: true })
  const { book } = (await fullIds(page, made.result)) as { book: string }
  const split = await ask("分けた相談", [
    { text: "左は問いです", book, side: "left" },
    { text: "右は見どころです", book: view.entry.id, page: view.page, ids: [box] },
  ])
  expect(split, JSON.stringify(split)).toMatchObject({ ok: true })
  const { pages } = (await fullIds(page, split.result)) as { pages: string[] }
  // 裏に箱のブックのスクリーン c3、前に問いと箱のページを分けて並べたスクリーン c2
  const back = { ...bookScreen([{ book: view.entry.id, page: view.page }]), i: "c3" }
  const front = bookScreen([
    { book, page: pages[0] },
    { book: view.entry.id, page: view.page },
  ])
  await page.goto(placeUrl([controlCenterScreen, back, front], ["c1", "c3", "c2"]))
  const title = page.getByRole("heading", { name: "分けた問い" })
  await expect(title).toBeVisible()
  const before = urlPlace(page)

  await page.getByRole("button", { name: /ツアーで見る\s*2 スポット/ }).click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  await expect(tour.getByText("左は問いです")).toBeVisible()
  await page.keyboard.press("ArrowRight")
  await expect(tour.getByText("右は見どころです")).toBeVisible()
  // ツアーのスクリーンでは、左に問い・右に箱
  await expect(title).toBeVisible()
  await expect(items(page).filter({ hasText: "見どころ", visible: true })).toBeVisible()
  await page.screenshot({ path: "test-results/tour-split.png" })
  // 一時スクリーンは画面の場所に入らない
  expect(urlPlace(page)).toEqual(before)
  await tour.getByRole("button", { name: "終わる" }).click()
  await expect(tour).toHaveCount(0)
  await expect(title).toBeVisible()
  expect(urlPlace(page)).toEqual(before)

  // 留まれば、ツアーのスクリーンがふつうのスクリーンになって履歴に積まれ、戻るで開始前に戻る
  await page.getByRole("button", { name: /ツアーで見る\s*2 スポット/ }).click()
  await expect(tour.getByText("左は問いです")).toBeVisible()
  await page.keyboard.press("Escape")
  await page
    .getByRole("alertdialog", { name: "ツアーを終えますか？" })
    .getByRole("button", { name: "ここに留まる" })
    .click()
  await expect(tour).toHaveCount(0)
  await expect.poll(() => urlPlace(page)).not.toEqual(before)
  await page.goBack()
  await expect.poll(() => urlPlace(page)).toEqual(before)
  await expect(title).toBeVisible()
})

test("利用者パネルの ? でヘルプセンターの一覧を開き、「画面のあらまし」を［始める］で始めると、一覧は閉じ、画面のボタンを 1 つずつ囲んでその画面を出し、前へで戻っても出し直し、終わると元の画面に戻す", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
  const list = page.getByRole("dialog", { name: "matomezu ヘルプセンター" })
  const overview = list.getByRole("listitem").filter({ hasText: "画面のあらまし" })
  await expect(overview).toContainText("12 スポット")
  await overview.getByRole("button", { name: "始める" }).click()
  await expect(list).toHaveCount(0)

  const tour = page.getByRole("dialog", { name: "ツアー" })
  const missing = tour.getByText("（指す物は今の画面に出ていません）")
  const tile = (name: string) => page.getByRole("button", { name, exact: true, pressed: true })
  const frames = page.locator("[data-cutout-frame]")
  await expect(tour.getByText("1 / 12")).toBeVisible()
  await expect(tour.getByText(/コントロールセンター/)).toBeVisible()
  // 吹き出しの上の辺に鳥が 1 羽
  const bird = page.locator("[data-tour-bird] [data-bird-walk]")
  await expect(bird).toHaveCount(1)
  for (const [at, text, shown] of [
    [2, /AI に頼む作業をチケットに/, "プロジェクト"],
    [3, /AI からの郵便/, "郵便箱"],
    [4, /ブック（図や文書）/, "書庫"],
  ] as const) {
    await page.keyboard.press("ArrowRight")
    await expect(tour.getByText(`${at} / 12`)).toBeVisible()
    await expect(tour.getByText(text)).toBeVisible()
    await expect(missing).toHaveCount(0)
    await expect(tile(shown)).toBeVisible()
    // ボタンと、出した画面の両方を枠で囲む
    await expect(frames).toHaveCount(2)
  }
  // 前へで来ても、そのスポットが自分で画面を出す
  await page.keyboard.press("ArrowLeft")
  await expect(tour.getByText("3 / 12")).toBeVisible()
  await expect(tile("郵便箱")).toBeVisible()
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("ArrowRight")
  // 横断検索は、サイドパネルを開いて、ボタンと一緒に囲む。次へ進むと閉じる
  await expect(tour.getByText("5 / 12")).toBeVisible()
  const sidePanel = page.getByRole("complementary", { name: "左サイドパネル" })
  await expect(sidePanel.getByRole("tabpanel")).toBeVisible()
  await expect(frames).toHaveCount(2)
  await page.keyboard.press("ArrowRight")
  await expect(tour.getByText("6 / 12")).toBeVisible()
  await expect(sidePanel.getByRole("tabpanel")).toHaveCount(0)
  await page.keyboard.press("ArrowRight")
  await expect(tour.getByText("7 / 12")).toBeVisible()
  await expect(tour.getByText(/ここに AI の情報が出ます/)).toBeVisible()
  await expect(missing).toHaveCount(0)
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowRight")
  // ブックスクリーンのスポットは、ツアー用のブックを開いた本物のブックスクリーンを囲む
  await expect(tour.getByText("9 / 12")).toBeVisible()
  await expect(page.locator("[data-example-look]")).toHaveCount(0)
  await expect(
    page
      .getByRole("button", { name: /繰り返し/ })
      .or(page.getByRole("tab", { name: /繰り返し/ }))
      .first(),
  ).toBeVisible()
  await expect(missing).toHaveCount(0)
  // 右プレスメニューは、ツアー用のブックの上に開いて囲む。ポインタが離れても、窓から焦点が外れても閉じない
  await page.keyboard.press("ArrowRight")
  await expect(tour.getByText("10 / 12")).toBeVisible()
  const picker = page.locator("[data-picker]")
  await expect(picker.getByRole("button", { name: "選択ツール" })).toBeVisible()
  await expect(picker.locator("[data-minimap]")).toBeVisible()
  await expect(missing).toHaveCount(0)
  await expect(tour.locator("[data-centered]")).toHaveCount(0) // 指す物が在る
  await expect(tour.getByRole("img", { name: /開いた右プレスメニュー/ })).toHaveCount(0)
  await page.mouse.move(5, 5)
  await page.evaluate(() => window.dispatchEvent(new Event("blur")))
  await page.waitForFunction(() => document.getAnimations().length === 0)
  await afterFrames(page)
  await expect(picker).toHaveCount(1)
  await page.screenshot({ path: "test-results/tour-overview-10.png" })
  // 窓の大きさが変わっても、新しい真ん中に開き直して囲む
  const wide = page.viewportSize()!
  await page.setViewportSize({ width: 1017, height: 635 })
  await afterFrames(page)
  await expect(picker.getByRole("button", { name: "選択ツール" })).toBeVisible()
  await expect(missing).toHaveCount(0)
  await expect
    .poll(async () => {
      const around = (await picker.getByRole("button", { name: "選択ツール" }).boundingBox())!
      return Math.round(around.x + around.width / 2)
    })
    .toBe(Math.round(1017 / 2))
  await expect(tour.getByRole("button", { name: "次へ" })).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: "test-results/tour-overview-10-small.png" })
  await page.setViewportSize(wide)
  await expect(picker).toHaveCount(1)
  await expect(bird).toHaveCount(1)
  await page.keyboard.press("ArrowRight")
  await expect(tour.getByText("11 / 12")).toBeVisible()
  await expect(picker).toHaveCount(0)
  await expect(tour.getByText(/全体設定を開きます/)).toBeVisible()
  await expect(missing).toHaveCount(0)
  await page.keyboard.press("ArrowRight")
  await tour.getByRole("button", { name: "終わる" }).click()
  await expect(tour).toHaveCount(0)
  await expect(tile("プロジェクト")).toBeVisible()
  // 鳥は飛び去る（動きを減らす設定では、すぐ消える）
  await expect(page.locator("[data-tour-bird]")).toHaveCount(0)
})

const MAIL_SPOTS = 13
// 「郵便の読み方」のスポットのうち、選ばれているタブと、一覧の見出しの下に見える字
const MAIL_SHOWN: Record<number, { tab: RegExp; text: string }> = {
  3: { tab: /^AI/, text: "図を直しました" },
  10: { tab: /^質問/, text: "集まり方" },
  12: { tab: /^人/, text: "来週の打ち合わせ" },
  13: { tab: /^送信箱/, text: "打ち合わせの資料" },
}

// 「郵便の読み方」を一覧から始め、全部のスポットを進める。どのスポットも指す物を囲む（指す物が無く真ん中に出ることは無い）
async function takeMailTour(page: Page) {
  await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
  const list = page.getByRole("dialog", { name: "matomezu ヘルプセンター" })
  const mailTour = list.getByRole("listitem").filter({ hasText: "郵便の読み方" })
  await expect(mailTour).toContainText(`${MAIL_SPOTS} スポット`)
  await mailTour.getByRole("button", { name: "始める" }).click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  const missing = tour.getByText("（指す物は今の画面に出ていません）")
  // 吹き出しは、抜く所が無いときだけ真ん中に出る（data-centered）
  const centered = tour.locator("[data-centered]")
  for (let at = 1; at <= MAIL_SPOTS; at++) {
    if (at > 1) await page.keyboard.press("ArrowRight")
    await expect(tour.getByText(`${at} / ${MAIL_SPOTS}`)).toBeVisible()
    await expect(missing).toHaveCount(0)
    await expect(centered).toHaveCount(0)
    const shown = MAIL_SHOWN[at]
    if (shown) {
      await expect(mailboxPane(page).getByRole("tab", { name: shown.tab, includeHidden: true })).toHaveAttribute(
        "aria-selected",
        "true",
      )
      await expect(mailboxPane(page).getByText(shown.text).first()).toBeVisible()
    }
    // 撮るのは、コンテンツエリアの滑り込みが終わってから
    await page.waitForFunction(() => document.getAnimations().length === 0)
    await afterFrames(page)
    await page.screenshot({ path: `test-results/tour-mail-guide-${at}.png` })
  }
  await tour.getByRole("button", { name: "終わる" }).click()
  await expect(tour).toHaveCount(0)
}

test("使い方のツアー「郵便の読み方」は、ツアー用の郵便で郵便箱の画面の物を順に囲み、終えるとツアー用の郵便は残らない。本物の郵便は読んだことにしない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const mails = () => storedRecords<{ id: string }>(page.request, "@matomezu/base:mail")
  const before = await mails()
  await takeMailTour(page)
  expect(await mails()).toEqual(before)
  const sent = await aiPerform(page, {
    action: "@matomezu/base:mail-send",
    args: { from: "D64", title: "知らせ", body: "読んでください" },
  })
  expect(sent, JSON.stringify(sent)).toMatchObject({ ok: true })
  // 郵便箱を出してから始める（ツアーを終えると、郵便箱を出したまま）
  await page.getByRole("button", { name: "郵便箱", exact: true }).click()
  const aiTab = mailboxPane(page).getByRole("tab", { name: /^AI/ })
  await expect(aiTab).toContainText("1")
  await takeMailTour(page)
  // ツアーが選んだ郵便は、見たことにしない（AI の区分の未読の数は 1 のまま）
  await expect(aiTab).toContainText("1")
  await expect(mailboxPane(page).getByText("知らせ").first()).toBeVisible()
  await expect(mailboxPane(page).getByText("図を直しました")).toHaveCount(0)
})

const MAIL_REMOVE_SPOT = 6

test("使い方のツアー「郵便の読み方」は、郵便箱の 2 つ目の範囲から始めても、消すボタンを押せる様子で見せる。終えると元の範囲に戻り、チェックは残らない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  for (let n = 1; n <= 31; n++)
    await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "D64", title: `ほかの郵便${n}` } })
  await page.getByRole("button", { name: "郵便箱", exact: true }).click()
  const pane = mailboxPane(page)
  const trash = pane.getByRole("button", { name: "チェックした郵便を消す", includeHidden: true })
  await pane.getByRole("button", { name: "古い郵便" }).click()
  await expect(pane.getByText("31–31 / 31")).toBeVisible()
  await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
  const list = page.getByRole("dialog", { name: "matomezu ヘルプセンター" })
  const mailTour = list.getByRole("listitem").filter({ hasText: "郵便の読み方" })
  await mailTour.getByRole("button", { name: "始める" }).click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  for (let at = 1; at <= MAIL_SPOTS; at++) {
    if (at > 1) await page.keyboard.press("ArrowRight")
    await expect(tour.getByText(`${at} / ${MAIL_SPOTS}`)).toBeVisible()
    if (at === MAIL_REMOVE_SPOT) await expect(trash).toBeEnabled()
  }
  await tour.getByRole("button", { name: "終わる" }).click()
  await expect(tour).toHaveCount(0)
  await expect(pane.getByText("31–31 / 31")).toBeVisible()
  await expect(trash).toBeDisabled()
})

const TASKBOARD_SPOTS = 16
// 「タスクボード」のうち、プロジェクト設定を開いて見せるスポットと、選ばれているタブ
const SETTINGS_SPOTS: Record<number, string> = { 8: "全般", 9: "全般", 10: "チケットタグ", 11: "レーン" }

// 「ストーリーマップ」のスポットが順に指す物（切り替え・［＋ ストーリー］・カードと矢印・右の枠・番号・プロンプト・進捗・［終了させる］・［ボード表示］・拡大と縮小）
const STORY_MAP_POINTS = [
  "[data-board-switch] > :last-child",
  '[data-story-map] button:has-text("ストーリー")',
  "[data-story-card]",
  'aside[aria-label="ストーリー"]',
  'aside[aria-label="ストーリー"] [class*="sideLabel"]',
  'button[aria-label="ストーリープロンプトを書く"]',
  "[data-story-progress]",
  'aside button:has-text("終了")',
  'aside button:has-text("ボード表示")',
  'span:has(> button[aria-label="全体を見せる"])',
]

test("窓が低くて指す物がスクロールの外にあれば、見える所へずらしてから囲み、次へ進むと元の所へ戻す", async ({
  page,
}) => {
  await joinedAiAuth()
  await page.setViewportSize({ width: 1266, height: 500 })
  await page.goto(CONTROL_CENTER_URL)
  await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
  const row = page
    .getByRole("dialog", { name: "matomezu ヘルプセンター" })
    .getByRole("listitem")
    .filter({ hasText: /^画面のあらまし/ })
  await row.getByRole("button", { name: "始める" }).click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  const settled = page.locator("dialog[data-cutout]:not([data-settling])")
  const missing = tour.getByText("（指す物は今の画面に出ていません）")
  for (let at = 2; at <= 8; at++) {
    await expect(settled).toBeVisible()
    await page.keyboard.press("ArrowRight")
    await expect(tour.getByText(`${at} / 12`)).toBeVisible()
  }
  await expect(settled).toBeVisible()
  const leave = page.getByRole("button", { name: "退室", includeHidden: true })
  await expect(missing).toHaveCount(0)
  await expect(leave).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: "test-results/tour-scrolled.png" })
  // ツアーの途中で窓をもっと低くしても、ずらし直す
  await page.setViewportSize({ width: 1266, height: 420 })
  await expect(leave).toBeInViewport({ ratio: 1 })
  await expect(missing).toHaveCount(0)
  // 広げるとブラウザがスクロールの位置を縮める。それでも、離れると元の所へ戻る
  await page.setViewportSize({ width: 1266, height: 600 })
  await expect(leave).toBeInViewport({ ratio: 1 })
  // 前の、上にある物のスポットへ戻ると、ずらした所も戻る
  for (let at = 7; at >= 5; at--) {
    await page.keyboard.press("ArrowLeft")
    await expect(tour.getByText(`${at} / 12`)).toBeVisible()
    await expect(settled).toBeVisible()
  }
  await expect(page.getByRole("button", { name: "郵便箱", exact: true, includeHidden: true })).toBeInViewport({
    ratio: 1,
  })
  await expect(leave).not.toBeInViewport()
})

test("画面の動かないスポットへ進む間は、幕だけにならず、どこかを抜いたままにする", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.goto(CONTROL_CENTER_URL)
  await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
  const row = page
    .getByRole("dialog", { name: "matomezu ヘルプセンター" })
    .getByRole("listitem")
    .filter({ hasText: /^タスクボード/ })
  await row.getByRole("button", { name: "始める" }).click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  const settled = page.locator("dialog[data-cutout]:not([data-settling])")
  for (let at = 2; at <= 3; at++) {
    await expect(settled).toBeVisible()
    await page.keyboard.press("ArrowRight")
    await expect(tour.getByText(`${at} / ${TASKBOARD_SPOTS}`)).toBeVisible()
  }
  await expect(settled).toBeVisible()
  await page.evaluate(() => {
    Object.assign(window, { dark: 0 })
    const look = () => {
      const tour = document.querySelector("dialog[data-cutout]")
      const marks = tour?.querySelectorAll(":scope > [style], :scope > svg").length ?? 0
      if (marks < 2) (window as unknown as { dark: number }).dark++
      requestAnimationFrame(look)
    }
    look()
  })
  await page.keyboard.press("ArrowRight")
  await expect(tour.getByText(`4 / ${TASKBOARD_SPOTS}`)).toBeVisible()
  await expect(settled).toBeVisible()
  await afterFrames(page)
  expect(await page.evaluate(() => (window as unknown as { dark: number }).dark)).toBe(0)
})

// 吹き出しが見えている間の、スポットの番号ごとの置き場所（毎こま記録する）。スポットが替わって落ち着いたあとに動けば、2 つ以上になる
async function recordBubbles(page: Page): Promise<() => Promise<Record<string, string[]>>> {
  await page.evaluate(() => {
    const seen: Record<string, string[]> = {}
    Object.assign(window, { bubblesSeen: seen })
    const look = () => {
      const tour = document.querySelector("dialog[data-cutout]")
      const bubble = tour?.querySelector(":scope > div:last-child")
      const at = bubble?.textContent?.match(/(\d+) \/ \d+/)?.[1]
      if (tour && bubble && at && !tour.hasAttribute("data-settling")) {
        const r = bubble.getBoundingClientRect()
        const place = [r.left, r.top, r.width, r.height].map(Math.round).join(" ")
        const places = seen[at] ?? []
        seen[at] = places
        if (places.at(-1) !== place) places.push(place)
      }
      requestAnimationFrame(look)
    }
    look()
  })
  return () => page.evaluate(() => (window as unknown as { bubblesSeen: Record<string, string[]> }).bubblesSeen)
}

for (const [name, spots] of [
  ["タスクボード", TASKBOARD_SPOTS],
  ["画面のあらまし", 12],
] as const)
  test(`アニメーションのある画面でも、ツアー「${name}」の吹き出しは、画面が落ち着いてから出て、出たあとは動かない`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await page.goto(CONTROL_CENTER_URL)
    await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
    const row = page
      .getByRole("dialog", { name: "matomezu ヘルプセンター" })
      .getByRole("listitem")
      .filter({ hasText: new RegExp(`^${name}`) })
    const seen = await recordBubbles(page)
    await row.getByRole("button", { name: "始める" }).click()
    const tour = page.getByRole("dialog", { name: "ツアー" })
    for (let at = 1; at <= spots; at++) {
      await expect(tour.getByText(`${at} / ${spots}`)).toBeVisible()
      await expect(page.locator("dialog[data-cutout]:not([data-settling])")).toBeVisible()
      await page.waitForFunction(() =>
        document
          .getAnimations()
          .every(a => a.effect?.getComputedTiming().endTime === Infinity || a.playState !== "running"),
      )
      await afterFrames(page)
      if (name === "画面のあらまし" && at === 10) {
        // 右プレスメニューは、滑り込み終えたブックスクリーンの真ん中に開く
        const tool = (await page.locator("[data-picker]").getByRole("button", { name: "選択ツール" }).boundingBox())!
        expect(Math.round(tool.x + tool.width / 2)).toBe(Math.round(page.viewportSize()!.width / 2))
      }
      if (at < spots) await page.keyboard.press("ArrowRight")
    }
    const moved = Object.entries(await seen()).filter(([, places]) => places.length > 1)
    expect(moved).toEqual([])
  })

test("窓が小さく、どこに出しても指す物を隠す吹き出しは、横長で低くして窓の下の端に出す", async ({ page }) => {
  await page.setViewportSize({ width: 1017, height: 635 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
  const row = page
    .getByRole("dialog", { name: "matomezu ヘルプセンター" })
    .getByRole("listitem")
    .filter({ hasText: /^タスクボード/ })
  await row.getByRole("button", { name: "始める" }).click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  for (let at = 2; at <= 11; at++) await page.keyboard.press("ArrowRight")
  await expect(tour.getByText(`11 / ${TASKBOARD_SPOTS}`)).toBeVisible()
  const low = tour.locator("[data-low]")
  await expect(low).toBeVisible()
  await afterFrames(page)
  const box = (await low.boundingBox())!
  expect(box.width).toBeGreaterThan(700)
  expect(box.height).toBeLessThan(320)
  expect(Math.round(box.y + box.height)).toBe(635 - 12)
  await page.screenshot({ path: "test-results/tour-low-bubble.png" })
  // 指す物が小さいスポットに移ると、いつもの形に戻る
  await page.keyboard.press("ArrowRight")
  await expect(tour.getByText(`12 / ${TASKBOARD_SPOTS}`)).toBeVisible()
  await expect(low).toHaveCount(0)
})

test("使い方のツアー「タスクボード」は、プロジェクトが無くても、ツアー用のプロジェクトの物を順に囲み、終えるとプロジェクトは残らず始めた郵便箱に戻る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await page.getByRole("button", { name: "郵便箱", exact: true }).click()
  await expect(mailboxPane(page)).toBeVisible()
  const projects = () => storedRecords<{ id: string }>(page.request, "@matomezu/taskboard:project")
  const before = await projects()
  const { sent, failed } = watchRequests(page)
  await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
  const row = page
    .getByRole("dialog", { name: "matomezu ヘルプセンター" })
    .getByRole("listitem")
    .filter({ hasText: /^タスクボード/ })
  await expect(row).toContainText(`${TASKBOARD_SPOTS} スポット`)
  await row.getByRole("button", { name: "始める" }).click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  for (let at = 1; at <= TASKBOARD_SPOTS; at++) {
    if (at > 1) await page.keyboard.press("ArrowRight")
    await expect(tour.getByText(`${at} / ${TASKBOARD_SPOTS}`)).toBeVisible()
    await expect(tour.locator("[data-centered]")).toHaveCount(0)
    // 撮るのは、コンテンツエリアの滑り込みや一覧の開け閉めが終わってから
    await page.waitForFunction(() => document.getAnimations().length === 0)
    await afterFrames(page)
    // 設定は、その中を見せるスポットの間だけ開き、幕はその上に出る（幕のボタンを押せる）
    const settings = page.locator("dialog[data-dialog-frame]")
    const tab = SETTINGS_SPOTS[at]
    await expect(settings).toHaveCount(tab === undefined ? 0 : 1)
    if (tab !== undefined) {
      await expect(settings.locator('[role="tab"][aria-selected="true"]')).toHaveText(tab)
      // 設定のスクロールの外にある行も、見える所へずらして囲む
      if (at === 9) await expect(settings.locator('[class*="addedRows"]')).toBeInViewport({ ratio: 0.99 })
      await tour.getByRole("button", { name: "次へ" }).click({ trial: true })
      await page.keyboard.press("Escape")
      const ask = page.getByRole("alertdialog", { name: "ツアーを終えますか？" })
      await ask.getByRole("button", { name: "続ける" }).click()
      await expect(settings).toHaveCount(1)
    }
    await page.screenshot({ path: `test-results/tour-taskboard-${at}.png` })
  }
  await expect(page.locator("[data-board]")).toHaveCount(1)
  await expect(page.locator("[data-board]")).toContainText("ツアーのプロジェクト")
  await tour.getByRole("button", { name: "終わる" }).click()
  await expect(tour).toHaveCount(0)
  await expect(mailboxPane(page)).toBeVisible()
  expect(await projects()).toEqual(before)
  // 窓の中にも残っていない（プロジェクトの画面を開いて確かめる）
  await page.getByRole("button", { name: "プロジェクト", exact: true }).first().click()
  await expect(mailboxPane(page)).toHaveCount(0)
  await expect(page.getByText("ツアーのプロジェクト")).toHaveCount(0)
  expect(sent.filter(r => r.method === "POST" && r.path === "/api/perform")).toEqual([])
  expect(failed).toEqual([])
})

test("使い方のツアー「ストーリーマップ」は、スポットごとにストーリーの地図の物を囲み、ボードを替えてもブラウザの履歴を増やさない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const projects = () => storedRecords<{ id: string }>(page.request, "@matomezu/taskboard:project")
  const before = await projects()
  const { sent, failed } = watchRequests(page)
  await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
  const row = page
    .getByRole("dialog", { name: "matomezu ヘルプセンター" })
    .getByRole("listitem")
    .filter({ hasText: /^ストーリーマップ/ })
  await row.getByRole("button", { name: "始める" }).click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  await expect(tour.getByText(`1 / ${STORY_MAP_POINTS.length}`)).toBeVisible()
  const history = await page.evaluate(() => window.history.length)
  for (const [i, points] of STORY_MAP_POINTS.entries()) {
    const at = i + 1
    if (at > 1) await page.keyboard.press("ArrowRight")
    await expect(tour.getByText(`${at} / ${STORY_MAP_POINTS.length}`)).toBeVisible()
    await expect(page.locator("[data-story-map]")).toBeVisible()
    await expect.poll(() => holeHolds(page, points), { message: `spot ${at}` }).toBe(true)
    await page.waitForFunction(() => document.getAnimations().length === 0)
    await afterFrames(page)
    await page.screenshot({ path: `test-results/tour-map-${at}.png` })
    // カードのスポットは、そこから出る矢印と、その先のカードまで囲む
    if (at === 3) {
      const card = await page.locator("[data-story-card]").first().boundingBox()
      const hole = await tour.locator("[data-cutout-frame], :scope > div").first().boundingBox()
      expect(hole!.width).toBeGreaterThan(card!.width * 2)
    }
  }
  expect(await page.evaluate(() => window.history.length)).toBe(history)
  await tour.getByRole("button", { name: "終わる" }).click()
  await expect(tour).toHaveCount(0)
  expect(await projects()).toEqual(before)
  // 言語の設定は、窓の始まりに窓が 1 回だけ書く（ツアーの書き込みではない）
  const written = sent.filter(r => r.method === "POST" && r.path === "/api/perform")
  expect(written.filter(r => !r.text.includes('"only":"unset"'))).toEqual([])
  expect(failed).toEqual([])
})

// 「チケット」のスポットが順に指す、チケットスクリーンの物
const TICKET_POINTS = [
  'section[aria-label="チケット"]',
  'section[aria-label="チケット"] [class*="numbered"] > :first-child',
  'section[aria-label="チケット"] div:has(> span:text-is("担当"))',
  'section[aria-label="チケット"] div:has(> label input[type="range"])',
  'section[aria-label="チケット"] span:has(> span > button[aria-label="タグを付ける"])',
  'section[aria-label="チケット"] div:has(> select)',
  'section[aria-label="チケット"] div:has(> section[aria-label="本文"])',
  'section[aria-label="チケット"] [class*="historyScroll"]',
  'section[aria-label="チケット"] [data-work-book]',
  'section[aria-label="チケット"] span:has(> button[aria-label="チケットをロックする"])',
]

test("使い方のツアー「チケット」は、ツアー用のチケットを開いて画面の物を順に囲み、終えるとチケットは残らず始めた所に戻る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const tickets = () => storedRecords<{ id: string }>(page.request, "@matomezu/taskboard:ticket")
  const before = await tickets()
  await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
  const row = page
    .getByRole("dialog", { name: "matomezu ヘルプセンター" })
    .getByRole("listitem")
    .filter({ hasText: /^チケット/ })
  await row.getByRole("button", { name: "始める" }).click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  for (const [i, points] of TICKET_POINTS.entries()) {
    const at = i + 1
    if (at > 1) await page.keyboard.press("ArrowRight")
    await expect(tour.getByText(`${at} / ${TICKET_POINTS.length}`)).toBeVisible()
    await page.waitForFunction(() => document.getAnimations().length === 0)
    await afterFrames(page)
    await expect.poll(() => holeHolds(page, points), { message: `spot ${at}` }).toBe(true)
    // 番号の絵は、画面に出ている番号と同じ番号で描く
    if (at === 2) {
      const number = await page.locator('section[aria-label="チケット"] [class*="numbered"] > span').first().innerText()
      const parts = tour.getByRole("img", { name: "チケット番号の読み方の絵" }).locator("b")
      await expect.poll(async () => (await parts.allInnerTexts()).join("")).toBe(number)
    }
    await page.waitForFunction(() => document.getAnimations().length === 0)
    await afterFrames(page)
    await page.screenshot({ path: `test-results/tour-ticket-${at}.png` })
  }
  await tour.getByRole("button", { name: "終わる" }).click()
  await expect(tour).toHaveCount(0)
  await expect(page.locator('section[aria-label="チケット"]')).toHaveCount(0)
  // ツアーのチケットスクリーンは、画面の場所（URL）に残らない
  expect(page.url()).not.toContain("ticket-screen")
  expect(await tickets()).toEqual(before)
})

// 窓 page が常駐に送った要求と、4xx・5xx の答えを集める
function watchRequests(page: Page) {
  const sent: { method: string; path: string; text: string }[] = []
  const failed: string[] = []
  page.on("request", r => {
    const url = new URL(r.url())
    sent.push({ method: r.method(), path: url.pathname, text: `${url.pathname}${url.search} ${r.postData() ?? ""}` })
  })
  page.on("response", r => {
    if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`)
  })
  return { sent, failed }
}

// ブックスクリーンの、ページを足す＋
const ADD_PAGE_POINT = 'button[aria-label="ページを足す"]'

// 「ページの直し方」のスポットが順に指す物（書庫の［新規作成］・ページ・道具の切り替え・フッタ行・ページを足す＋・ツールボックス・元に戻す・鳥ツール〈参加している AI が無いので、道具の切り替え〉）
const PAGE_TOUR_POINTS = [
  'button:has-text("ブック新規作成")',
  "[data-stage]",
  "button[data-ring]",
  "[data-stage] + div, div:has(> [data-book-name])",
  ADD_PAGE_POINT,
  '[role="toolbar"]',
  'button[aria-label^="元に戻す"]',
  'button[data-ring] [data-front="true"]',
  "[data-stage] [data-item]",
]
const PAGE_TOUR_SPOTS = PAGE_TOUR_POINTS.length
// 新しい伝言のスタンド
const tellStand = (page: Page) => page.locator('[data-stand-layer] [role="tab"]').filter({ hasText: "個別指示" })

// 幕の抜いた所が、locator の物のどれかの真ん中を含み、高さがその物とほぼ同じか
async function holeHolds(page: Page, points: string) {
  const hole = await page
    .getByRole("dialog", { name: "ツアー" })
    .locator("[data-cutout-frame], :scope > div")
    .first()
    .boundingBox()
  if (!hole) return false
  for (const el of await page.locator(points).all()) {
    const b = await el.boundingBox()
    if (!b || b.width === 0) continue
    const x = b.x + b.width / 2
    const y = b.y + b.height / 2
    const inside = x > hole.x && x < hole.x + hole.width && y > hole.y && y < hole.y + hole.height
    if (inside && hole.height <= b.height + 60 /* 鳥ツールで選んだ物は、上の鳥まで囲む */) return true
  }
  return false
}

// 「ページの直し方」を一覧から始めて、最初のスポットを出す
async function startPageTour(page: Page) {
  await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
  const list = page.getByRole("dialog", { name: "matomezu ヘルプセンター" })
  const row = list.getByRole("listitem").filter({ hasText: /^ページの直し方/ })
  await expect(row).toContainText(`${PAGE_TOUR_SPOTS} スポット`)
  await row.getByRole("button", { name: "始める" }).click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  await expect(tour.getByText(`1 / ${PAGE_TOUR_SPOTS}`)).toBeVisible()
  return tour
}

test("使い方のツアー「ページの直し方」は、ほかのブックがある書庫から始めると、ツアー用のブックを一時スクリーンに開いて物を順に囲み、終えるとブックが消えて始めた所に戻る。常駐には送らず、ツアーの途中で読み直しても、終えたあとに戻っても壊れない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  for (const title of ["ひとつ目", "ふたつ目"]) {
    const made = await userPerform<{ book: string }>(page, "@matomezu/base:book-create", {
      title,
      into: "library-home",
    })
    expect(made, JSON.stringify(made)).toMatchObject({ ok: true })
    const added = await userPerform(
      page,
      "@matomezu/base:page-add",
      { type: "@matomezu/drawing:drawing", title: "図" },
      { book: made.result!.book },
    )
    expect(added, JSON.stringify(added)).toMatchObject({ ok: true })
  }
  await page.goto(CONTROL_CENTER_URL)
  await expect(page.getByText("ふたつ目").first()).toBeVisible()
  const before = await storedBooks(page.request)
  const rows = async () => {
    const data = await (await page.request.get("/api/data")).json()
    return { pages: data.pages, folders: data.folders }
  }
  const stored = await rows()
  const startUrl = page.url()
  const { sent, failed } = watchRequests(page)

  // 1 周: スポットごとに指す物を囲む（真ん中に出ない）。一時スクリーンは URL に書かないので、ツアー用のブックの id は URL にも履歴にも残らない
  const tour = await startPageTour(page)
  for (let at = 1; at <= PAGE_TOUR_SPOTS; at++) {
    if (at > 1) await page.keyboard.press("ArrowRight")
    await expect(tour.getByText(`${at} / ${PAGE_TOUR_SPOTS}`)).toBeVisible()
    await expect(tour.locator("[data-centered]")).toHaveCount(0)
    await page.waitForFunction(() => document.getAnimations().length === 0)
    await expect.poll(() => holeHolds(page, PAGE_TOUR_POINTS[at - 1]!), { message: `spot ${at}` }).toBe(true)
    await page.screenshot({ path: `test-results/tour-page-${at}.png` })
    expect(urlStages(page)).toEqual([])
    // ＋は、開いたメニューと一緒に囲む。幕や吹き出しを押しても、メニューは開いたまま。次のスポットへ進むと閉じる
    const menu = page.getByRole("menu")
    if (PAGE_TOUR_POINTS[at - 1] === ADD_PAGE_POINT) {
      await page.mouse.click(5, 5)
      await tour.getByText(`${at} / ${PAGE_TOUR_SPOTS}`).click()
      await afterFrames(page)
      await expect(menu).toBeVisible()
      await expect(tour.locator("[data-cutout-frame]")).toHaveCount(2)
    } else await expect(menu).toHaveCount(0)
    // 最後は、鳥ツールで選んだ図形（鳥が乗る）と、開いた伝言のスタンドを一緒に囲む。幕や吹き出しを押しても、スタンドは開いたまま
    if (at === PAGE_TOUR_SPOTS) {
      await page.mouse.click(5, 5)
      await tour.getByText(`${at} / ${PAGE_TOUR_SPOTS}`).click()
      await afterFrames(page)
      await expect(tellStand(page)).toBeVisible()
      await expect(page.locator('button[data-ring][data-tool="@matomezu/base:bird"]')).toBeVisible()
      await expect(tour.locator("[data-cutout-frame]")).toHaveCount(2)
    } else await expect(tellStand(page)).toHaveCount(0)
    // 書庫の［新規作成］は、作るボタンだけを囲む（隣の元に戻すは囲まない）
    if (at === 1) expect(await holeHolds(page, 'button[aria-label^="元に戻す"]')).toBe(false)
  }
  await afterFrames(page)
  const duringTour = sent.filter(r => r.path.startsWith("/api/")).map(r => `${r.method} ${r.text}`)
  await tour.getByRole("button", { name: "終わる" }).click()
  await expect(tour).toHaveCount(0)
  expect(page.url()).toBe(startUrl)
  expect(await rows()).toEqual(stored)
  expect(await storedBooks(page.request)).toEqual(before)
  // 間に、常駐のどの口（アクション・窓に出ている物・画像など）にも何も頼んでいない
  expect(duringTour).toEqual([])
  expect(failed).toEqual([])

  // 終えたあとにブラウザの「戻る」を押しても、普通の画面のまま
  const ordinary = async () => {
    await expect(tour).toHaveCount(0)
    await expect(page.getByText("ふたつ目").first()).toBeVisible()
    await expect(page.getByText("仕組みの構成")).toHaveCount(0)
    expect(failed).toEqual([])
  }
  await page.goBack()
  await ordinary()

  // 本物の AI が参加していても、同じ所を見せる。前のスポットに戻ると、スタンドは閉じて鳥ツールの絵を囲む
  await joinedAiAuth()
  await page.goto(CONTROL_CENTER_URL)
  await startPageTour(page)
  for (let at = 2; at <= PAGE_TOUR_SPOTS; at++) {
    await page.keyboard.press("ArrowRight")
    await expect(tour.getByText(`${at} / ${PAGE_TOUR_SPOTS}`)).toBeVisible()
  }
  await expect(tellStand(page)).toBeVisible()
  await page.keyboard.press("ArrowLeft")
  await expect(tellStand(page)).toHaveCount(0)
  await expect(page.locator('button[data-ring][data-tool="@matomezu/base:bird"]')).toBeVisible()
  await expect.poll(() => holeHolds(page, 'button[data-ring] [data-front="true"]')).toBe(true)

  // 途中で読み直すと、ツアー用のブックは消えて普通の画面に戻る
  await page.reload()
  await ordinary()
  expect(await rows()).toEqual(stored)

  // ツアーのあとに本物のブックを作ると、常駐へ送る（ここで見えるので、ツアーの間に無かったことも sent で確かめられている）
  const was = sent.length
  await page.getByRole("button", { name: "ブック新規作成" }).click()
  await page.getByRole("dialog", { name: "新しいブック" }).getByLabel("ブックの名前").fill("本物のブック")
  await page.keyboard.press("Enter")
  await expect.poll(() => sent.slice(was).some(r => r.method === "POST" && r.path === "/api/perform")).toBe(true)
  await expect.poll(async () => (await storedBooks(page.request)).length).toBe(before.length + 1)
})

test("ページだけ・ブックだけを指すスポットは、ステージに見えているページの全体を幕から抜き、吹き出しはページに重ならない隅に小さく出す。抜いた所のホイールでページを送れ、畳めばスポットを替えるまで小さいまま", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 640 })
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await aiView(page, ai)
  const view = (await (await page.request.get("/api/ai/view", { headers: ai })).json()) as {
    entry: { id: string }
    page: string
  }
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: {
      title: "ページの相談",
      questions: [
        {
          title: "ページの問い",
          question: "このページで良いですか",
          tour: [
            { text: "このページです", book: view.entry.id, page: view.page },
            { text: "このブックです", book: view.entry.id },
          ],
        },
      ],
    },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages } = (await fullIds(page, asked.result)) as { book: string; pages: string[] }
  await page.goto(stagesUrl([{ book, page: pages[0] }]))
  await page.getByRole("button", { name: /ツアーで見る\s*2 スポット/ }).click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  const bubble = tour.locator(":scope > div").last()
  const hole = tour.locator(":scope > div").first()
  const paper = page.locator("[data-paper-surface]").first()
  const stage = page.locator("[data-stage]").filter({ has: paper })
  // 抜いた所は、紙をステージの見えている所で切った所（切られていれば縁のとおり、切られていなければ少し空けて）
  const holds = async () => {
    const [h, p, s] = [await hole.boundingBox(), await paper.boundingBox(), await stage.boundingBox()]
    if (!h || !p || !s) return false
    const left = Math.max(p.x, s.x)
    const top = Math.max(p.y, s.y)
    const right = Math.min(p.x + p.width, s.x + s.width)
    const bottom = Math.min(p.y + p.height, s.y + s.height)
    const near = (a: number, b: number) => Math.abs(a - b) <= 7
    return near(h.x, left) && near(h.y, top) && near(h.x + h.width, right) && near(h.y + h.height, bottom)
  }
  const apart = async () => {
    const [h, b] = [(await hole.boundingBox())!, (await bubble.boundingBox())!]
    return b.x >= h.x + h.width || b.x + b.width <= h.x || b.y >= h.y + h.height || b.y + b.height <= h.y
  }
  for (const [at, text] of [
    [1, "このページです"],
    [2, "このブックです"],
  ] as const) {
    if (at > 1) await page.keyboard.press("ArrowRight")
    await expect(tour.getByText(`${at} / 2`)).toBeVisible()
    await expect(tour.getByText(text)).toBeVisible()
    await expect(tour.locator("[data-centered]")).toHaveCount(0)
    await expect(tour.getByText("（指す物は今の画面に出ていません）")).toHaveCount(0)
    await expect.poll(holds).toBe(true)
    // 隅に置けるなら、吹き出しはページに重ならない（置けなければ横長で低く）
    if ((await tour.locator("[data-low]").count()) === 0) expect(await apart()).toBe(true)
    await page.screenshot({ path: `test-results/tour-whole-page-${at}.png` })
  }
  // 抜いた所で回したホイールで、ページ（紙）を送る。抜いた所の外では送らない
  await page.keyboard.press("ArrowLeft")
  await expect(tour.getByText("1 / 2")).toBeVisible()
  await expect.poll(holds).toBe(true)
  const h = (await hole.boundingBox())!
  const before = (await paper.boundingBox())!
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await page.mouse.wheel(0, 200)
  await expect.poll(async () => (await paper.boundingBox())!.y).toBeLessThan(before.y)
  await expect.poll(holds).toBe(true)
  // 畳むと、隅に小さく出し、次へ進むと開き直す
  await tour.getByRole("button", { name: "畳む" }).click()
  await expect(tour.getByText("このページです")).toHaveCount(0)
  const small = tour.locator("[data-small]")
  await expect(small).toBeVisible()
  const folded = (await small.boundingBox())!
  expect(folded.width).toBeLessThan(260)
  await page.screenshot({ path: "test-results/tour-whole-page-folded.png" })
  await tour.getByRole("button", { name: "次へ" }).click()
  await expect(tour.getByText("このブックです")).toBeVisible()
  await expect(small).toHaveCount(0)
})
