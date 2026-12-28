// チケットスクリーン: URL で開く（開いているチケットの id が画面の場所に入る）。番号・名前・タグ・担当・履歴（起票の行つき・ワーカーブックのクエスチョンの吹き出し）を見せ、名前・本文・優先度を直すと反映し、
// 読み直しても残り、巣箱で閉じる。ロック中は直せず、AI の上書きは直している間だけ断られる

import type { Locator } from "@playwright/test"
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { aiPerform, fullIds, joinParticipant, userPerform } from "./helpers/ai"
import { stillBox } from "./helpers/motion"
import { noteText, tellStand } from "./helpers/note"
import { storedRecords } from "./helpers/stored"
import { picker, pickTool } from "./helpers/tool-picker"
import { bookScreen, CONTROL_CENTER_URL, controlCenterScreen, placeUrl, ticketScreen } from "./helpers/url"

// 窓が低い（800px 未満）ときの、チケットスクリーンを全画面で開く動きを確かめる（上下に分ける動きは ticket-split.spec.ts）
test.use({ viewport: { width: 1280, height: 720 } })

const NOW = "2026-11-12T00:00:00.000Z"
// 利用者として行うアクションの、言葉と時刻
const AT_NOW = { lang: "ja", now: NOW }
const TICKET = "@matomezu/taskboard:ticket"
const LONG_TITLE = "一覧の列の配置と、狭い窓で開いたときの見出しの並べ方についての相談"
// チケット ticket のチケットスクリーンがカレントスクリーンになっている場所の URL（後ろにブックスクリーン c2 とコントロールセンター c1）
const open = (ticket: string) =>
  placeUrl([controlCenterScreen, bookScreen([{ book: null }]), ticketScreen(ticket)], ["c2", "c1", "c3"])

// プロジェクトを作ってチケットを足す（チケット履歴に起票の行が付く）
async function setup(page: Page) {
  const made = await userPerform(
    page,
    "@matomezu/taskboard:project-add",
    { name: "P", prefix: "T-" },
    undefined,
    AT_NOW,
  )
  const project = made.result?.project ?? ""
  const added = await userPerform(
    page,
    "@matomezu/taskboard:ticket-add",
    {
      project,
      name: "ログイン画面を直す",
      lane: "unsorted",
      body: "# 本文\n\nはじめの文",
    },
    undefined,
    AT_NOW,
  )
  const ticket = added.result?.ticket ?? ""
  return { project, ticket }
}

test("URL でチケットを開くと、チケットの枠と本文が右から出る。チケット履歴の行は押せない", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await expect(screen.getByRole("heading", { name: "ログイン画面を直す" })).toBeVisible()
  await expect(screen.getByText("T-0001")).toBeVisible()
  await expect(screen.getByText("起票日時")).toBeVisible()
  // チケットスクリーンは、窓の高さいっぱいに広がる（下の行は、置いた物が無いので描かない）
  const box = await screen.boundingBox()
  const size = page.viewportSize()
  expect(box?.height ?? 0).toBeGreaterThan((size?.height ?? 0) - 60)
  await expect(page.locator("footer").getByRole("button", { name: "コントロールセンター" })).toHaveCount(0)
  // 閉じて右へ出ているクエスチョンの枠が、チケットスクリーンを包むスクロールの枠に横スクロールを作らない
  const wide = await screen.evaluate(el => {
    for (let e = el.parentElement; e; e = e.parentElement) {
      const x = getComputedStyle(e).overflowX
      if ((x === "auto" || x === "scroll") && e.scrollWidth > e.clientWidth + 1) return true
    }
    return false
  })
  expect(wide).toBe(false)
  // 本文のスクロールバーは、本文の枠の右端に沿う（枠の右の線の内側まで）
  const gap = await screen.evaluate(el => {
    const preview = el.querySelector('[class*="preview"]')
    const frame = preview?.closest("section")
    return frame && preview
      ? Math.round(frame.getBoundingClientRect().right - 1 - preview.getBoundingClientRect().right)
      : -1
  })
  expect(gap).toBe(0)
  // チケット履歴: 起票の行（置いたレーンと担当。行は押せない）
  await expect(screen.getByText("未分類、担当なし")).toBeVisible()
  await expect(screen.getByRole("button", { name: "未分類、担当なし" })).toHaveCount(0)
  // 帯の巣箱（コントロールセンターへ）で閉じる
  // 閉じるときは右へ滑り出る（最初から右に描いて、動かずに消えない）: 押した直後に、見出しは画面の中にあり、右へ動いている
  const heading = screen.getByRole("heading", { name: "ログイン画面を直す" })
  const before = (await heading.boundingBox())?.x ?? 0
  const width = page.viewportSize()?.width ?? 0
  await screen.getByRole("button", { name: "コントロールセンター" }).click()
  const samples = await page.evaluate(
    () =>
      new Promise<number[]>(resolve => {
        const xs: number[] = []
        const h = [...document.querySelectorAll("h1,h2,h3")].find(e => e.textContent === "ログイン画面を直す")
        const tick = () => {
          if (h?.isConnected) xs.push(h.getBoundingClientRect().x)
          // 見出しが画面から外れるまで集める（コマの数で打ち切らない）
          if (h?.isConnected) requestAnimationFrame(tick)
          else resolve(xs)
        }
        requestAnimationFrame(tick)
      }),
  )
  expect(samples[0]).toBeLessThan(width)
  expect(Math.max(...samples)).toBeGreaterThan(before)
  await expect(heading).toBeHidden()
})

test("名前・優先度・チケットボリューム・本文は直したそばから反映され、読み直しても残る。巣箱で閉じる", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await screen.getByRole("button", { name: "名前を編集" }).click()
  const name = screen.getByRole("textbox", { name: "チケットの名前" })
  await name.fill("ログイン画面を直した")
  await name.press("Enter")
  await expect(screen.getByRole("heading", { name: "ログイン画面を直した" })).toBeVisible()
  // 優先度のつまみ: キーで 1 段上げる
  const slider = screen.getByRole("slider", { name: "優先度" })
  await slider.focus()
  await slider.press("ArrowRight")
  await expect(slider).toHaveAttribute("aria-valuetext", "大")
  // チケットボリュームのつまみ: 見積もっていない「未」から 1 段上げて XS に
  const volume = screen.getByRole("slider", { name: "規模" })
  await expect(volume).toHaveAttribute("aria-valuetext", "未")
  await volume.focus()
  await volume.press("ArrowRight")
  await expect(volume).toHaveAttribute("aria-valuetext", "XS")
  // 本文を編集に切り替えて書く
  await screen.getByRole("button", { name: "編集", exact: true }).click()
  await screen.getByRole("textbox", { name: "本文（マークダウン）" }).fill("書き直した本文")
  await expect
    .poll(async () => {
      const t = (
        await storedRecords<{ name: string; priority: string; volume: string; body: string }>(page.request, TICKET)
      )[0]
      return t ? [t.name, t.priority, t.volume, t.body] : []
    })
    .toEqual(["ログイン画面を直した", "high", "xs", "書き直した本文"])
  await page.reload()
  await expect(
    page.getByRole("region", { name: "チケット" }).first().getByRole("heading", { name: "ログイン画面を直した" }),
  ).toBeVisible()
  await page.goBack()
  await expect(page.getByRole("heading", { name: "ログイン画面を直した" })).toHaveCount(0)
})

test("ロック中のチケットは直せず、帯のロックで外すと直せる。無いチケットは「ありません」と出る", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  await userPerform(page, "@matomezu/taskboard:ticket-lock", {}, { record: ticket }, AT_NOW)
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await expect(screen.getByRole("button", { name: "名前を編集" })).toHaveCount(0)
  await expect(screen.getByRole("slider", { name: "優先度" })).toBeDisabled()
  await expect(screen.getByRole("slider", { name: "規模" })).toBeDisabled()
  await screen.getByRole("button", { name: "チケットのロックを外す" }).click()
  await expect(screen.getByRole("button", { name: "名前を編集" })).toBeVisible()
  await page.goto(open("nothing"))
  await expect(page.getByText("このチケットはありません")).toBeVisible()
})

test("名前を直している間は、AI がそのチケットを変えると断られ（being-edited）、確定すると変えられる", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  const ai = await joinedAiAuth()
  const prioritize = async (priority: string) =>
    await aiPerform(
      page,
      { action: "@matomezu/taskboard:ticket-update", args: { priority }, on: { record: ticket } },
      ai,
    )
  // 呼ぶたびに優先度を大と小で替える（同じ値を送り直すと何も変えないので、ロックが届く前に一度通ると、そのあとは断られない）
  let flip = 0
  const rename = () => prioritize(flip++ % 2 === 0 ? "high" : "low")
  // AI の変更が画面に届くのを見てから直し始める（常駐とつながる前に直し始めると、直していることが常駐に届かない）。
  // ここで小にしておくと、下の初めの呼び（大）も値を変える
  expect((await prioritize("low")).ok).toBe(true)
  await expect(screen.getByRole("slider", { name: "優先度" })).toHaveAttribute("aria-valuetext", "小")
  await screen.getByRole("button", { name: "名前を編集" }).click()
  await expect.poll(async () => (await rename()).reason).toBe("being-edited")
  await screen.getByRole("textbox", { name: "チケットの名前" }).press("Escape")
  await expect.poll(async () => (await rename()).ok).toBe(true)
})

test("本文を直してチケットスクリーンから離れると、チケット履歴に「本文を更新しました」の行が 1 行だけ足される。直さずに離れたときは足されない", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  const lines = async () => {
    return (
      await storedRecords<{ topic: string; text: string; by: { kind: string } }>(
        page.request,
        "@matomezu/taskboard:ticket-history",
      )
    ).filter(l => l.topic === "@matomezu/taskboard:topic-body")
  }
  // 本文を直さずに（優先度だけ変えて）開いて戻る: 足されない
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await expect(screen.getByRole("button", { name: "本文", exact: true })).toBeVisible()
  const slider = screen.getByRole("slider", { name: "優先度" })
  await slider.focus()
  await slider.press("ArrowRight")
  await expect(slider).toHaveAttribute("aria-valuetext", "大")
  await screen.getByRole("button", { name: "コントロールセンター" }).click()
  await expect(screen.getByRole("heading", { name: "ログイン画面を直す" })).toBeHidden()
  expect(await lines()).toHaveLength(0)
  // 本文を何度か打って戻る: 1 行
  await page.goto(open(ticket))
  const again = page.getByRole("region", { name: "チケット" }).first()
  await again.getByRole("button", { name: "編集", exact: true }).click()
  const source = again.getByRole("textbox", { name: "本文（マークダウン）" })
  await source.fill("一度目")
  await source.fill("二度目")
  await again.getByRole("button", { name: "コントロールセンター" }).click()
  await expect.poll(async () => (await lines()).map(l => [l.text, l.by.kind])).toEqual([["", "user"]])
  // チケット履歴の一覧には、題と文が出る
  await page.goto(open(ticket))
  await expect(page.getByRole("region", { name: "チケット" }).first().getByText("本文を更新しました")).toBeVisible()
})

test("ボードのカードを押すとチケットスクリーンが開き、帯の戻る（ブラウザの履歴を戻す）で閉じる。もう一度押すと、また開く", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  // レーンに入れたチケットが、ボードのカードになる（未分類のチケットは、レーンには出ない）
  const result = (
    await userPerform<{ project: string; lanes: { id: string }[] }>(
      page,
      "@matomezu/taskboard:project-add",
      { name: "P", prefix: "T-" },
      undefined,
      AT_NOW,
    )
  ).result!
  const added = await userPerform(
    page,
    "@matomezu/taskboard:ticket-add",
    {
      project: result.project,
      name: "ログイン画面を直す",
      lane: result.lanes[0]?.id ?? "",
    },
    undefined,
    AT_NOW,
  )
  const ticket = added.result?.ticket ?? ""
  const card = page.locator(`[data-card="${ticket}"]`)
  await card.click()
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await expect(screen.getByRole("heading", { name: "ログイン画面を直す" })).toBeVisible()
  await screen.getByRole("button", { name: "戻る" }).click()
  await expect(page.getByRole("heading", { name: "ログイン画面を直す" })).toHaveCount(0)
  await card.click()
  await expect(
    page.getByRole("region", { name: "チケット" }).first().getByRole("heading", { name: "ログイン画面を直す" }),
  ).toBeVisible()
})

test("タグは「＋」の一覧から付け、バッヂの × で外す。付いたタグはプロジェクトの順に並び、ロック中は付け外しできない", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  const add = screen.getByRole("button", { name: "タグを付ける" })
  const picker = screen.getByRole("dialog", { name: "タグを付ける" })
  const badges = screen.locator("[data-tag]")
  // バグを付けてからタスクを付けても、並びはプロジェクトの順（タスク・バグ）
  await add.click()
  await picker.getByRole("button", { name: "バグ" }).click()
  await expect(picker).toHaveCount(0)
  await add.click()
  await picker.getByRole("button", { name: "タスク" }).click()
  await expect(badges).toHaveText(["タスク", "バグ"])
  // 全部付くと「＋」は出ない
  await expect(add).toHaveCount(0)
  await screen.getByRole("button", { name: "タグ「タスク」を外す" }).click()
  await expect(badges).toHaveText(["バグ"])
  // ロック中は × も「＋」も出ない
  await screen.getByRole("button", { name: "チケットをロックする" }).click()
  await expect(screen.getByRole("button", { name: "タグ「バグ」を外す" })).toHaveCount(0)
  await expect(add).toHaveCount(0)
})

test("カードのタグは、M でも L でも 2 行に入るだけ並び、入らない分は「+N」になる。優先度とチケットボリュームの印には重ならない。名前は M なら 1 行、L なら全部を折り返して出す", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const result = (
    await userPerform<{ project: string; lanes: { id: string }[] }>(
      page,
      "@matomezu/taskboard:project-add",
      { name: "P", prefix: "T-" },
      undefined,
      AT_NOW,
    )
  ).result!
  const names = ["調べ物", "見直し", "画面", "サーバー", "急ぎ", "あとで", "相談", "文書"]
  const tags = names.map(name => ({ name, color: "primary", enabled: true, prompt: "" }))
  const name = "タグの多いチケット".repeat(5)
  expect(
    (
      await userPerform(
        page,
        "@matomezu/taskboard:project-update",
        { tags, cardSize: "medium" },
        { record: result.project },
        AT_NOW,
      )
    ).ok,
  ).toBe(true)
  const added = await userPerform(
    page,
    "@matomezu/taskboard:ticket-add",
    {
      project: result.project,
      name,
      lane: result.lanes[0]?.id ?? "",
      tags: names,
      priority: "highest",
      volume: "xl",
    },
    undefined,
    AT_NOW,
  )
  const card = page.locator(`[data-card="${added.result?.ticket ?? ""}"]`)
  const shown = card.locator("[data-tag]")
  const more = card.locator("[data-more]")
  const rows = () =>
    card.locator("[data-tag], [data-more]").evaluateAll(els => new Set(els.map(e => (e as HTMLElement).offsetTop)).size)
  // タグと「+N」が、優先度とチケットボリュームの印（どちらも title を持つ）に重ならない
  const apart = async () => {
    const boxes = (l: Locator) => l.evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON() as DOMRect))
    const marks = await boxes(card.locator('[title^="優先度"], [title^="規模"]'))
    expect(marks).toHaveLength(2)
    const [priority, volume] = marks as [DOMRect, DOMRect]
    const over = (a: DOMRect, b: DOMRect) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    expect(over(priority, volume)).toBe(false)
    for (const tag of await boxes(card.locator("[data-tag], [data-more]")))
      for (const mark of marks) expect(over(tag, mark)).toBe(false)
  }
  // 2 行に並び、残りは +N で、並べた数と足すと全部
  const fits = async () => {
    await expect(more).toBeVisible()
    await expect.poll(rows).toBe(2)
    await expect(more).toHaveText(`+${names.length - (await shown.count())}`)
    await apart()
  }
  const title = card.getByText(name)
  await expect(card).toHaveAttribute("data-size", "medium")
  await fits()
  const oneLine = (await title.boundingBox())!.height
  await userPerform(
    page,
    "@matomezu/taskboard:project-update",
    { cardSize: "large" },
    { record: result.project },
    AT_NOW,
  )
  await expect(card).toHaveAttribute("data-size", "large")
  await fits()
  // 45 字の名前は、L のカードの幅では 3 行になる
  expect((await title.boundingBox())!.height).toBeCloseTo(oneLine * 3, 0)
})

test("本文の、今あるチケットの番号がリンクになり、押すとそのチケットが開く。コードの中・今無い番号はそのまま。エスケープを含む字の中の番号もリンク", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const made = await userPerform(
    page,
    "@matomezu/taskboard:project-add",
    { name: "P", prefix: "L-" },
    undefined,
    AT_NOW,
  )
  const project = made.result?.project ?? ""
  const first = (
    await userPerform(
      page,
      "@matomezu/taskboard:ticket-add",
      { project, name: "行き先のチケット", lane: "unsorted" },
      undefined,
      AT_NOW,
    )
  ).result?.ticket as string
  const from = (
    await userPerform(
      page,
      "@matomezu/taskboard:ticket-add",
      {
        project,
        name: "元のチケット",
        lane: "unsorted",
        body: "続きは L-0001 を見る。`L-0001` はコード。L-0099 は無い。エスケープした L\\-0001 もリンク。",
      },
      undefined,
      AT_NOW,
    )
  ).result?.ticket as string
  await page.goto(open(from))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await expect(screen.getByRole("heading", { name: "元のチケット" })).toBeVisible()
  // 本文は、普通の文字の L-0001 だけがリンク（コードの中と、今無い L-0099 は違う。エスケープを含む字の中の物もリンク）
  const links = screen.locator("[data-markdown-word-link]")
  await expect(links).toHaveCount(2)
  await expect(links).toHaveText(["L-0001", "L-0001"])
  await expect(screen.getByText("L-0099")).toBeVisible()
  // 本文のリンクを押すと、そのチケットが開く
  await links.first().click()
  await expect(screen.getByRole("heading", { name: "行き先のチケット" })).toBeVisible()
  expect(first).not.toBe("")
})

test("番号のリンクで別のチケットへ移ると履歴に積まれ、帯の戻るで前のチケット、もう 1 回で来た所（コントロールセンター）に戻る。URL で直接開いた直後は戻るが押せず、巣箱は一発でコントロールセンターへ戻る", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const made = await userPerform(
    page,
    "@matomezu/taskboard:project-add",
    { name: "P", prefix: "B-" },
    undefined,
    AT_NOW,
  )
  const project = made.result?.project ?? ""
  const target = (
    await userPerform(
      page,
      "@matomezu/taskboard:ticket-add",
      { project, name: "リンク先", lane: "unsorted" },
      undefined,
      AT_NOW,
    )
  ).result?.ticket as string
  const from = (
    await userPerform(
      page,
      "@matomezu/taskboard:ticket-add",
      { project, name: "リンク元", lane: "unsorted", body: "先は B-0001 です" },
      undefined,
      AT_NOW,
    )
  ).result?.ticket as string
  expect(target).not.toBe(from)
  // 直接開いた直後は、戻る先が無いので押せない。巣箱はある
  await page.goto(open(from))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await expect(screen.getByRole("heading", { name: "リンク元" })).toBeVisible()
  await expect(screen.getByRole("button", { name: "戻る" })).toBeDisabled()
  await expect(screen.getByRole("button", { name: "コントロールセンター" })).toBeEnabled()
  // 巣箱の絵は線だけの絵（塗らない。塗ると黒い塊になる）
  const fill = await screen
    .getByRole("button", { name: "コントロールセンター" })
    .locator("svg")
    .evaluate(e => getComputedStyle(e).fill)
  expect(fill).toBe("none")
  // 本文のリンクで移ると、戻るが押せるようになり、押すと前のチケットに戻る
  await screen.locator("[data-markdown-word-link]").click()
  await expect(screen.getByRole("heading", { name: "リンク先" })).toBeVisible()
  await expect(screen.getByRole("button", { name: "戻る" })).toBeEnabled()
  await screen.getByRole("button", { name: "戻る" }).click()
  await expect(screen.getByRole("heading", { name: "リンク元" })).toBeVisible()
  // 先頭に戻ったので、また押せない
  await expect(screen.getByRole("button", { name: "戻る" })).toBeDisabled()
})

test("チケット履歴の行は 1 行で切り、切れている行だけ文末の「開く」で全文に、「閉じる」で 1 行に戻る。ツールチップは出さない", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const made = await userPerform(
    page,
    "@matomezu/taskboard:project-add",
    { name: "P", prefix: "W-" },
    undefined,
    AT_NOW,
  )
  const project = made.result?.project ?? ""
  const ticket = (
    await userPerform(
      page,
      "@matomezu/taskboard:ticket-add",
      { project, name: "長い履歴のチケット", lane: "unsorted" },
      undefined,
      AT_NOW,
    )
  ).result?.ticket as string
  // 名前の長いワークルームを 8 つ担当に入れる（移動の行が長くなる）。起票の行は短い
  const rooms: string[] = []
  for (let i = 0; i < 8; i++) {
    const made = await userPerform(page, "@matomezu/base:workroom-add", {
      name: `長い名前のワークルーム${i}番目の部屋`,
      bird: "@matomezu/base:bird-kind-inko",
    })
    rooms.push(made.result?.workroom ?? "")
  }
  expect(
    (await userPerform(page, "@matomezu/taskboard:ticket-update", { assignees: rooms }, { record: ticket }, AT_NOW)).ok,
  ).toBe(true)
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await expect(screen.getByText("未分類、担当なし")).toBeVisible()
  // 切れているのは長い行だけなので、「開く」は 1 つ
  const opener = screen.getByRole("button", { name: "開く" })
  await expect(opener).toHaveCount(1)
  await expect(opener).toHaveAttribute("aria-expanded", "false")
  // 長い行（日の li の中の、件の li なので内側の last）。開け閉めで「開く」が替わっても、文で同じ行を指す
  const row = screen.locator("li").filter({ hasText: "長い名前のワークルーム0番目" }).last()
  await expect(row.getByRole("button", { name: "開く" })).toHaveCount(1)
  await expect(row.locator("[title]")).toHaveCount(0)
  const closedHeight = (await row.boundingBox())?.height ?? 0
  // 開くと折り返して高くなり、文末の名前まで見え、「閉じる」に替わる
  await opener.click()
  const closer = row.getByRole("button", { name: "閉じる" })
  await expect(closer).toHaveAttribute("aria-expanded", "true")
  await expect.poll(async () => (await row.boundingBox())?.height ?? 0).toBeGreaterThan(closedHeight * 2)
  await expect(row.getByText("長い名前のワークルーム7番目の部屋", { exact: false })).toBeVisible()
  // 閉じると 1 行に戻り、また「開く」が出る
  await closer.click()
  await expect(row.getByRole("button", { name: "開く" })).toHaveAttribute("aria-expanded", "false")
  await expect.poll(async () => (await row.boundingBox())?.height ?? 0).toBe(closedHeight)
})

test("チケットのワーカーブックのクエスチョンは、履歴に名前と様子の吹き出しで出て、押すと右に問いと答えが並ぶ。答えているときは［答える］の「開く／分割で開く」でブックのクエスチョンを開く", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  const ai = (await joinParticipant(page, "たずね", { now: NOW })).headers
  const started = await aiPerform(
    page,
    { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: ticket } },
    ai,
  )
  expect(started, JSON.stringify(started)).toMatchObject({ ok: true })
  const asked = await aiPerform(
    page,
    {
      action: "@matomezu/question:question-ask",
      args: {
        title: LONG_TITLE,
        questions: [
          {
            title: "配置",
            question: "一覧の列はどちらに？",
            choices: { pick: "one", options: [{ label: "左" }, { label: "右", recommended: true }] },
          },
          { title: "名前", question: "この物の名前は？" },
        ],
      },
    },
    ai,
  )
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })

  await page.setViewportSize({ width: 420, height: 720 })
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  const back = screen.getByRole("button", { name: "チケット", exact: true })
  await screen.locator("[data-work-book]").click()
  await expect(screen.getByRole("region", { name: "作業ブック" })).toBeVisible()
  await back.click()
  const question = screen.getByRole("button", { name: `「${LONG_TITLE}」 答えています` })
  await question.click()
  await expect(screen.getByText("一覧の列はどちらに？")).toBeVisible()
  await stillBox(screen)
  await back.click()
  await expect(question).toHaveAttribute("aria-pressed", "true")
  await question.click()
  // 分けて開ける高さの窓
  await page.setViewportSize({ width: 1280, height: 900 })
  const side = page.getByRole("region", { name: "クエスチョン" })
  await expect(side.getByText("一覧の列はどちらに？")).toBeVisible()
  await expect(side.getByText("この物の名前は？")).toBeVisible()
  await expect(side.getByText("答えていない").first()).toBeVisible()
  await stillBox(side)
  // 閉じるボタンは、題が長くても枠の中にあり、右上にぶら下がるしおりと重ならない
  const close = (await side.getByRole("button", { name: "閉じる" }).boundingBox())!
  const pane = (await side.boundingBox())!
  expect(close.x + close.width).toBeLessThanOrEqual(pane.x + pane.width)
  const bookmark = (await page.locator('button[class*="bookmark_"]').first().boundingBox())!
  expect(close.x).toBeGreaterThanOrEqual(bookmark.x + bookmark.width)
  // ［答える］は「開く／分割で開く」を聞き、分割で開くと、チケットスクリーンを残してブックのクエスチョン（最初の問い）を開く
  await side.getByRole("button", { name: "答える" }).click()
  await page.getByRole("menuitem", { name: "分割で開く" }).click()
  await expect(page.getByRole("button", { name: /右/ }).first()).toBeVisible()
  await expect(page.getByRole("region", { name: "チケット" }).first()).toBeVisible()
})

test("本文の上に重なったクエスチョンの枠を囲むと、隠れた本文の字は引用に入らず、付けた伝言は隠れた本文をスクロールしても動かず、枠を閉じると消えて開くと戻る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  const ai = (await joinParticipant(page, "たずね", { now: NOW })).headers
  const body = Array.from({ length: 80 }, (_, i) => `段落 ${i} ${"隠れた字".repeat(40)}`).join("\n\n")
  for (const step of [
    { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: ticket } },
    { action: "@matomezu/taskboard:ticket-update", args: { body }, on: { record: ticket } },
    {
      action: "@matomezu/question:question-ask",
      args: { title: "配置の相談", questions: [{ title: "名前", question: "この物の名前は？" }] },
    },
  ]) {
    const done = await aiPerform(page, step, ai)
    expect(done, JSON.stringify(done)).toMatchObject({ ok: true })
  }
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await screen.getByRole("button", { name: "「配置の相談」 答えています" }).click()
  const side = page.getByRole("region", { name: "クエスチョン" })
  await expect(side.getByText("この物の名前は？")).toBeVisible()
  await stillBox(side)
  const pane = (await side.boundingBox())!
  const at = { x: pane.x + 80, y: pane.y + pane.height - 160 }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await pickTool(page, "鳥ツール")
  await expect(picker(page)).toHaveCount(0)
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 200, at.y + 100, { steps: 4 })
  await page.mouse.up()
  await expect(noteText(tellStand(page))).toHaveValue("") // 隠れた本文の字は引用に入らない
  await noteText(tellStand(page)).fill("問いのここ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("問いのここ")
  const before = await stillBox(bubble)
  const preview = page.locator("[data-revealable]", { hasText: "段落 79" }).last()
  await preview.evaluate(el => el.scrollTo(0, 60))
  expect(await preview.evaluate(el => el.scrollTop)).toBe(60)
  expect((await stillBox(bubble)).y).toBe(before.y)
  await side.getByRole("button", { name: "閉じる" }).click()
  await expect(bubble).toHaveCount(0)
  await screen.getByRole("button", { name: "「配置の相談」 答えています" }).click()
  await expect(bubble).toContainText("問いのここ")
})

test("本文の字を囲んで付けた伝言は、本文のスクロールに付いて動き、右を作業ブックの一覧に替えると出ず、本文に戻すとまた出る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  const ai = (await joinParticipant(page, "たずね", { now: NOW })).headers
  const body = Array.from({ length: 80 }, (_, i) => `段落 ${i} ${"本文の字".repeat(40)}`).join("\n\n")
  for (const step of [
    { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: ticket } },
    { action: "@matomezu/taskboard:ticket-update", args: { body }, on: { record: ticket } },
    {
      action: "@matomezu/question:question-ask",
      args: { title: "配置の相談", questions: [{ title: "名前", question: "この物の名前は？" }] },
    },
  ]) {
    const done = await aiPerform(page, step, ai)
    expect(done, JSON.stringify(done)).toMatchObject({ ok: true })
  }
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  const preview = page.locator("[data-revealable]", { hasText: "段落 79" }).last()
  const pane = await stillBox(preview)
  const at = { x: pane.x + 60, y: pane.y + 200 }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await pickTool(page, "鳥ツール")
  await expect(picker(page)).toHaveCount(0)
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 200, at.y + 60, { steps: 4 })
  await page.mouse.up()
  await noteText(tellStand(page)).fill("本文のここ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("本文のここ")
  const before = await stillBox(bubble)
  await preview.evaluate(el => el.scrollTo(0, 60))
  await expect.poll(async () => Math.round((await bubble.boundingBox())?.y ?? 0)).toBe(Math.round(before.y - 60))
  // 右の領域を作業ブックの一覧に替えると、隠れた本文の伝言は、吹き出しも縁にまとめたマークポインタも出ない（替わる動きが止まってから見る）
  await screen.locator("[data-work-book]").click()
  await stillBox(page.getByRole("region", { name: "作業ブック" }))
  await expect(page.locator("[data-mark-pointer]")).toHaveCount(0)
  await expect(bubble).toHaveCount(0)
  await screen.getByRole("button", { name: "本文", exact: true }).click()
  await expect(bubble).toContainText("本文のここ")
})

test("チケットのワーカーブックのクエスチョンをサブミットすると、様子の行の右にチケットへのリンクが出て、押すとチケットスクリーンを見せる", async ({
  page,
  newVisitorPage,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  const ai = (await joinParticipant(page, "たずね", { now: NOW })).headers
  await aiPerform(page, { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: ticket } }, ai)
  const asked = await aiPerform(
    page,
    {
      action: "@matomezu/question:question-ask",
      args: { title: "配置の相談", questions: [{ title: "名前", question: "この物の名前は？" }] },
    },
    ai,
  )
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await screen.getByRole("button", { name: "「配置の相談」 答えています" }).click()
  const side = page.getByRole("region", { name: "クエスチョン" })
  await side.getByRole("button", { name: "答える" }).click()
  await page.getByRole("menuitem", { name: "分割で開く" }).click()
  const link = page.getByRole("button", { name: /チケット「T-0001」へ/ }).filter({ hasText: "→" })
  await page.getByRole("button", { name: "次へ" }).click()
  await expect(link).toHaveCount(0)
  await page.getByRole("button", { name: "サブミット" }).click()
  await expect(page.getByText("回答済み", { exact: true })).toBeVisible()
  // チケットスクリーンは分けて開いたまま在るので、選ばせずにそれを見せる（開き方は横断検索の当たりと同じ、チケットの開き方）
  await link.click()
  await expect(page.getByRole("menuitem", { name: "分割で開く" })).toHaveCount(0)
  await expect(page.getByRole("region", { name: "チケット" }).first()).toBeVisible()
  // ビジターの窓でも、サブミットした問いを開くと中身が届く
  const v = await newVisitorPage()
  await v.goto(open(ticket))
  await v.getByRole("button", { name: /^「配置の相談」/ }).click()
  await expect(v.getByRole("region", { name: "クエスチョン" }).getByText("この物の名前は？")).toBeVisible()
})

test("クエスチョンの「前回の回答」を押すと、クエスチョンを上に残し、下半分のチケットスクリーンの右に前回の回答が出る。途中の答えは残る。低い窓では全画面で開き、戻ると続きから答えられる", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  const ai = (await joinParticipant(page, "たずね", { now: NOW })).headers
  await aiPerform(page, { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: ticket } }, ai)
  const ask = async (title: string, question: string) => {
    const args = { title, questions: [{ title: "名前", question }] }
    const asked = await aiPerform(page, { action: "@matomezu/question:question-ask", args }, ai)
    expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
    const { book, pages } = (await fullIds(page, asked.result)) as { book: string; pages: string[] }
    await page.goto(placeUrl([bookScreen([{ book, page: pages[0]! }])]))
    await expect(page.getByText(question)).toBeVisible()
  }
  const link = page.getByRole("button", { name: "前回の回答" })
  const write = page.getByRole("textbox", { name: "ほかの答え・補足" })
  await page.setViewportSize({ width: 1280, height: 900 })
  // 前にサブミットした物が無ければ、リンクは無い
  await ask("はじめの相談", "この物の名前は？")
  await expect(link).toHaveCount(0)
  await write.fill("巣箱がよい")
  await page.getByRole("button", { name: "次へ" }).click()
  await page.getByRole("button", { name: "サブミット" }).click()
  await expect(page.getByText("回答済み", { exact: true })).toBeVisible()

  await ask("次の相談", "では色は？")
  await write.fill("書きかけの答え")
  // 広いときは、問いの並びの「確かめる」の下に間を空けて出る
  await expect(link).toHaveCount(1)
  const check = (await page.getByRole("button", { name: /確かめる/ }).boundingBox())!
  expect((await link.boundingBox())!.y).toBeGreaterThan(check.y + check.height + 10)
  // 狭いときは、頭の行の右に出る（右上のしおりの帯に隠れない）
  await page.setViewportSize({ width: 600, height: 900 })
  await expect(link).toHaveCount(1)
  const head = (await link.boundingBox())!
  expect(head.x).toBeGreaterThan(300)
  expect(head.y).toBeGreaterThan(44)
  await page.setViewportSize({ width: 1280, height: 900 })
  await link.click()
  const side = page.getByRole("region", { name: "クエスチョン" })
  await expect(side.getByText("巣箱がよい")).toBeVisible()
  await expect(page.getByRole("button", { name: /「はじめの相談」/ })).toBeVisible()
  await expect(write).toHaveValue("書きかけの答え")
  await expect
    .poll(async () => {
      const top = (await write.boundingBox())!
      const below = (await side.boundingBox())!
      return top.y < 450 && below.y >= 440
    })
    .toBe(true)
  // もう見えていれば、場所を動かさずそのまま
  await link.click()
  await expect(page.getByRole("region", { name: "チケット" })).toHaveCount(1)

  // 分けられない低い窓: 全画面で開き、戻るとクエスチョンの続き
  await page.setViewportSize({ width: 558, height: 700 })
  await ask("三つめの相談", "では形は？")
  await write.fill("丸がよい")
  await link.click()
  await expect(side.getByText("巣箱がよい")).toBeVisible()
  await expect(write).not.toBeInViewport()
  await page.goBack()
  await expect(write).toBeInViewport()
  await expect(write).toHaveValue("丸がよい")
})

test("クエスチョンの図の「元のページを開く」で「分割で開く」を選ぶと、同じブックのステージを分けて、右に元のページを開く。もう分けていれば右を替える", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  const ai = (await joinParticipant(page, "たずね", { now: NOW })).headers
  await aiPerform(page, { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: ticket } }, ai)
  const first = await aiPerform(
    page,
    {
      action: "@matomezu/question:question-ask",
      args: { title: "下書き", questions: [{ title: "a", question: "a" }] },
    },
    ai,
  )
  const { book } = first.result as { book: string }
  const drawn = await aiPerform(
    page,
    {
      action: "@matomezu/base:page-add",
      args: { type: "@matomezu/markdown:markdown", title: "画面の配置" },
      on: { book },
    },
    ai,
  )
  const figure = (drawn.result as { page: string }).page
  const explained = await aiPerform(
    page,
    {
      action: "@matomezu/base:page-add",
      args: { type: "@matomezu/markdown:markdown", title: "案の説明", fields: { text: "# 案の中身" } },
      on: { book },
    },
    ai,
  )
  const detail = (explained.result as { page: string }).page
  const asked = await aiPerform(
    page,
    {
      action: "@matomezu/question:question-ask",
      args: {
        title: "配置の相談",
        questions: [
          {
            title: "一覧の列",
            question: "どちらに？",
            detail,
            scrap: { page: figure, area: { x: 0, y: 0, w: 780, h: 390 } },
          },
        ],
      },
    },
    ai,
  )
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(open(ticket))
  await page
    .getByRole("region", { name: "チケット" })
    .first()
    .getByRole("button", { name: "「配置の相談」 答えています" })
    .click()
  await page.getByRole("region", { name: "クエスチョン" }).getByRole("button", { name: "答える" }).click()
  await page.getByRole("menuitem", { name: "開く", exact: true }).click()
  await expect(page.getByText("「画面の配置」から")).toBeVisible()
  // 列より広い図は、列の幅に縮めて、切らずに描く（図の比のまま。範囲の下に余白 16px を足した比）
  const fig = await page.getByRole("figure", { name: /「画面の配置」から/ }).boundingBox()
  const shown = page.locator('figure [data-scrap="shown"]')
  const box = await shown.boundingBox()
  expect(fig && box && box.width <= fig.width && box.width < 780).toBe(true)
  expect(box && Math.abs(box.width / box.height - 780 / (390 + 16))).toBeLessThan(0.02)
  await page.getByRole("button", { name: /元のページを開く/ }).click()
  await page.getByRole("menuitem", { name: "分割で開く" }).click()
  // 左のステージにクエスチョンが残り、右のステージに元のページが開く
  await expect(page.getByRole("heading", { name: "一覧の列" })).toBeVisible()
  await expect(page.getByRole("button", { name: "ステージを閉じる" })).toHaveCount(2)
  await expect(page.getByRole("button", { name: "ソース", exact: true })).toBeVisible()
  // もう分けているときに説明のページを「分割で開く」と、ステージは足さずに右のステージをそのページに替える
  await page.getByRole("button", { name: /案の説明/ }).click()
  await page.getByRole("menuitem", { name: "分割で開く" }).click()
  await expect(page.getByRole("heading", { name: "案の中身" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "一覧の列" })).toBeVisible()
  await expect(page.getByRole("button", { name: "ステージを閉じる" })).toHaveCount(2)
  // クエスチョンのステージを広げている間に「分割で開く」と、左右が見える形に戻して右に開く（隠れた右にもう開いているページでも、別のページでも）
  const divider = page.locator("[data-divider]")
  for (const [button, shows] of [
    [/案の説明/, page.getByRole("heading", { name: "案の中身" })],
    [/元のページを開く/, page.getByRole("tab", { name: "画面の配置", selected: true })],
  ] as const) {
    await page.getByRole("button", { name: "ステージを広げる" }).first().click()
    await expect(divider).toHaveCount(0)
    await page.getByRole("button", { name: button }).first().click()
    await page.getByRole("menuitem", { name: "分割で開く" }).click()
    await expect(divider).toHaveCount(1)
    await expect(shows).toBeVisible()
    await expect(page.getByRole("heading", { name: "一覧の列" })).toBeVisible()
    await expect(page.getByRole("button", { name: "ステージを閉じる" })).toHaveCount(2)
  }
})

test("ブックの中で決着したクエスチョンを消すと、そのアンサーシートも常駐の同じ書き込みで消える", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  const ai = (await joinParticipant(page, "たずね", { now: NOW })).headers
  await aiPerform(page, { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: ticket } }, ai)
  const asked = await aiPerform(
    page,
    {
      action: "@matomezu/question:question-ask",
      args: { title: "配置の相談", questions: [{ title: "名前", question: "この物の名前は？" }] },
    },
    ai,
  )
  const { book, binder } = (await fullIds(page, asked.result)) as { book: string; binder: string }
  const sheet = ((await fullIds(page, asked.result)) as { sheet: string }).sheet
  // 決着させるのは問うた AI の取り下げ（利用者のキャンセルは問うた AI に知らせを送るので、窓から行わないと常駐が断る）
  await aiPerform(page, { action: "@matomezu/base:answer-sheet-withdraw", args: {}, on: { record: sheet } }, ai)
  expect((await storedRecords(page.request, "@matomezu/base:answer-sheet")).map(s => s.id)).toContain(sheet)
  expect((await userPerform(page, "@matomezu/base:binder-remove", { binder }, { book }, AT_NOW)).ok).toBe(true)
  expect((await storedRecords(page.request, "@matomezu/base:answer-sheet")).map(s => s.id)).not.toContain(sheet)
})

test("ワークルームの枠の履歴に、そのワークルームが問うたクエスチョンの吹き出しが出て、押すとチケットスクリーンが開き、右にそのクエスチョンが出る", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  const { room, headers: ai } = await joinParticipant(page, "たずね", { now: NOW })
  expect(
    await aiPerform(page, { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: ticket } }, ai),
  ).toMatchObject({ ok: true })
  const asked = await aiPerform(
    page,
    {
      action: "@matomezu/question:question-ask",
      args: { title: "枠からの相談", questions: [{ title: "名前", question: "この物の名前は？" }] },
    },
    ai,
  )
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })

  await page.setViewportSize({ width: 1280, height: 900 })
  // 行の真ん中には郵便とチケットの番号のボタンがあるので、左上を押す
  await page
    .locator(`[data-workroom="${room}"]`)
    .getByRole("button", { name: "たずね", exact: true })
    .click({ position: { x: 4, y: 4 } })
  await expect(page.locator("[data-workroom-panel]")).toBeVisible()
  const history = page.locator('[data-column="history"]')
  await expect(history).toContainText("取りかかり")
  // 窓が狭くて列に読める幅が残らないと、吹き出しは次の行へ送られ、問うた AI の鳥も同じ行に並ぶ
  await page.setViewportSize({ width: 1024, height: 900 })
  const line = history.locator("li li").filter({ hasText: "枠からの相談" })
  const time = (await line.locator("span").first().boundingBox())!
  const bubble = (await line.getByRole("button", { name: "枠からの相談" }).boundingBox())!
  expect(bubble.width).toBeGreaterThanOrEqual(130)
  expect(bubble.y).toBeGreaterThanOrEqual(time.y + time.height)
  const bird = (await line.locator("[class*=said_] > :last-child").boundingBox())!
  expect(bird.x).toBeGreaterThan(bubble.x + bubble.width)
  expect(Math.abs(bird.y + bird.height / 2 - (bubble.y + bubble.height / 2))).toBeLessThan(3)
  await history.getByRole("button", { name: "「枠からの相談」 答えています" }).click()
  await expect(page.getByRole("region", { name: "チケット" }).first()).toBeVisible()
  await expect(page.getByRole("region", { name: "クエスチョン" }).getByText("この物の名前は？")).toBeVisible()
})

test("完了のチケットを開くと、本文が届くまで「読み込み中」と出し、その間も名前を直せる。届いた本文は直せ、ビジターの窓でも読める", async ({
  page,
  newVisitorPage,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  expect((await userPerform(page, "@matomezu/taskboard:ticket-complete", {}, { record: ticket }, AT_NOW)).ok).toBe(true)
  const arrive = Promise.withResolvers<void>()
  await page.route("**/api/hold", async route => {
    await arrive.promise
    await route.continue()
  })
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await expect(screen.getByRole("status")).toHaveText("読み込み中…")
  await expect(screen.getByText("（本文なし）")).toHaveCount(0)
  await screen.getByRole("button", { name: "名前を編集" }).click()
  await screen.getByRole("textbox", { name: "チケットの名前" }).fill("届く前に直した名前")
  await page.keyboard.press("Enter")
  await expect(screen.getByRole("heading", { name: "届く前に直した名前" })).toBeVisible()
  arrive.resolve()
  await expect(screen.getByText("はじめの文")).toBeVisible()
  await expect(screen.getByRole("status")).toHaveCount(0)
  const stored = async () =>
    (await storedRecords<{ id: string; name: string; body: string }>(page.request, TICKET)).find(t => t.id === ticket)
  expect(await stored()).toMatchObject({ name: "届く前に直した名前", body: "# 本文\n\nはじめの文" })

  await screen.getByRole("button", { name: "縦分割" }).click()
  await screen.getByRole("textbox", { name: "本文（マークダウン）" }).fill("閉じたあとに直した文")
  await expect.poll(async () => (await stored())?.body).toBe("閉じたあとに直した文")
  const v = await newVisitorPage()
  await v.goto(open(ticket))
  await expect(v.getByRole("region", { name: "チケット" }).first().getByText("閉じたあとに直した文")).toBeVisible()
})

test("完了のチケットだけ、帯の削除のボタンから確かめて消せる。記入済みの行は、チェックボックスを外したままならリリースノートに残り、スクリーンは閉じる", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  const remove = screen.getByRole("button", { name: "チケットを削除" })
  // 完了でないうちは出さない
  await expect(screen.getByRole("button", { name: "チケットをロックする" })).toBeVisible()
  await expect(remove).toHaveCount(0)
  expect((await userPerform(page, "@matomezu/taskboard:ticket-complete", {}, { record: ticket }, AT_NOW)).ok).toBe(true)
  const written = await userPerform(page, "@matomezu/taskboard:release-note-write", {
    ticket,
    releaseNote: { state: "written", text: "消しても残る行" },
  })
  expect(written.ok, JSON.stringify(written)).toBe(true)
  await expect(remove).toBeVisible()
  // ロックの切り替えと縦の中心がそろう
  const [a, b] = await Promise.all([
    remove.boundingBox(),
    screen.getByRole("button", { name: "チケットをロックする" }).boundingBox(),
  ])
  expect(Math.abs((a?.y ?? 0) + (a?.height ?? 0) / 2 - ((b?.y ?? 0) + (b?.height ?? 0) / 2))).toBeLessThan(1)
  await remove.click()
  const line = page.getByRole("checkbox", { name: /リリースノートの行も消す/ })
  await expect(line).not.toBeChecked()
  await page.getByRole("button", { name: "削除する" }).click()
  await expect(page.getByRole("region", { name: "チケット" })).toHaveCount(0)
  expect((await storedRecords<{ id: string }>(page.request, TICKET)).some(t => t.id === ticket)).toBe(false)
  const kept = await storedRecords<{ text: string }>(page.request, "@matomezu/taskboard:kept-release-note")
  expect(kept.map(k => k.text)).toContain("消しても残る行")
})

test("幅800px未満では本文と左列を往復でき、選択・位置と編集中の入力を保つ", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  const resize = (width: number, height = 660) => page.setViewportSize({ width, height })
  await resize(558)
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  const body = screen.getByRole("region", { name: "本文" })
  const choose = screen.getByRole("button", { name: "本文", exact: true })
  const back = screen.getByRole("button", { name: "チケット", exact: true })
  await expect(choose).toBeVisible()
  await expect(body).toBeHidden()
  await stillBox(screen)
  await choose.click()
  await expect(body.getByText("はじめの文")).toBeVisible()
  await expect(choose).toBeHidden()
  await stillBox(body)
  await body.getByRole("button", { name: "編集", exact: true }).click()
  const editor = body.getByRole("textbox", { name: "本文（マークダウン）" })
  await editor.fill("書きかけの本文")
  await resize(800)
  await expect(choose).toBeVisible()
  await expect(back).toBeHidden()
  await resize(799)
  await expect(back).toBeVisible()
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue("書きかけの本文")
  await back.click()
  await expect(choose).toHaveAttribute("aria-pressed", "true")
  await resize(420, 360)
  await choose.scrollIntoViewIfNeeded()
  const top = (await stillBox(choose)).y
  await choose.click()
  await expect(editor).toHaveValue("書きかけの本文")
  await back.click()
  await expect(choose).toBeInViewport()
  expect((await stillBox(choose)).y).toBeCloseTo(top, 0)
  await resize(900)
  await screen.getByRole("button", { name: "名前を編集" }).click()
  const name = screen.getByRole("textbox", { name: "チケットの名前" })
  await name.fill("書きかけの名前")
  await resize(420)
  await expect(body).toBeHidden()
  await expect(name).toHaveValue("書きかけの名前")
  await expect(name).toBeFocused()
})
