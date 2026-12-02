// チケットスクリーン: URL で開く（開いているチケットの id が画面の場所に入る）。番号・名前・タグ・担当・履歴（起票の行つき・ワーカーブックのクエスチョンの吹き出し）を見せ、名前・本文・優先度を直すと反映し、
// 読み直しても残り、巣箱で閉じる。ロック中は直せず、AI の上書きは直している間だけ断られる
import { aiAuth, CONTROL_CENTER_URL, expect, joinedAiAuth, type Page, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { storedRecords } from "./helpers/stored"
import { showProjectBoard } from "./helpers/taskboard"

// 窓が低い（800px 未満）ときの、チケットスクリーンを全画面で開く動きを確かめる（上下に分ける動きは ticket-split.spec.ts）
test.use({ viewport: { width: 1280, height: 720 } })

const NOW = "2026-11-12T00:00:00.000Z"
const TICKET = "@matomezu/taskboard:ticket"
// チケット ticket のチケットスクリーンがカレントスクリーンになっている場所の URL（後ろにブックスクリーン c2 とコントロールセンター c1）
const open = (ticket: string) =>
  `/?sc=${encodeURIComponent(
    JSON.stringify({
      s: [
        { i: "c1", d: "@matomezu/control-center:screen" },
        { i: "c2", d: "@matomezu/base:book-screen", g: { l: [{ b: null, v: [1, 0, 0] }], c: 0, r: 0.5 } },
        { i: "c3", d: "@matomezu/taskboard:ticket-screen", p: { ticket } },
      ],
      o: ["c2", "c1", "c3"],
    }),
  )}`

async function perform(page: Page, action: string, args: object, on?: object) {
  const res = await page.request.post("/api/perform", {
    data: { actions: [{ action, args, ...(on ? { on } : {}), lang: "ja", now: NOW }] },
  })
  return (await res.json()) as { ok: boolean; result?: Record<string, string> }
}

// プロジェクトを作ってチケットを足し、チケット履歴を書く
async function setup(page: Page) {
  const made = await perform(page, "@matomezu/taskboard:project-add", { prefix: "T-" })
  const project = made.result?.project ?? ""
  const added = await perform(page, "@matomezu/taskboard:ticket-add", {
    project,
    name: "ログイン画面を直す",
    body: "# 本文\n\nはじめの文",
  })
  const ticket = added.result?.ticket ?? ""
  await perform(page, "@matomezu/taskboard:ticket-history-add", {
    ticket,
    topic: "@matomezu/taskboard:topic-status",
    text: "調べています",
  })
  return { project, ticket }
}

// AI を 1 人参加させ、ワークルーム name に受け入れる。AI の入口に付けるヘッダを返す
async function participant(page: Page, name: string) {
  const joined = (await (
    await page.request.post("/api/ai/join", {
      headers: aiAuth(),
      data: {
        ai: "claude",
        model: "opus-5",
        env: "wsl-linux",
        sessionName: name,
        link: `link-${name}`,
        sessionId: `s-${name}`,
      },
    })
  ).json()) as { participant: string }
  const made = await perform(page, "@matomezu/base:workroom-add", { name, bird: "buncho" })
  await perform(
    page,
    "@matomezu/base:participant-accept",
    { workroom: made.result?.workroom ?? "" },
    { record: joined.participant },
  )
  return { ...aiAuth(), "X-Matomezu-Participant": joined.participant }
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
  // チケット履歴: 起票の行・状況（行は押せない）
  await expect(screen.getByText("チケットを起票しました")).toBeVisible()
  await expect(screen.getByText("調べています")).toBeVisible()
  await expect(screen.getByRole("button", { name: "調べています" })).toHaveCount(0)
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
      const body = await (await page.request.get("/api/data")).json()
      const t = (
        Object.values(body.records[TICKET] ?? {}) as { name: string; priority: string; volume: string; body: string }[]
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
  await perform(page, "@matomezu/taskboard:ticket-lock", {}, { record: ticket })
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
  // 呼ぶたびに優先度を大と小で替える（同じ値を送り直すと何も変えないので、ロックが届く前に一度通ると、そのあとは断られない）
  let flip = 0
  const rename = async () =>
    (
      await page.request.post("/api/ai/perform", {
        headers: ai,
        data: {
          action: "@matomezu/taskboard:ticket-update",
          args: { priority: flip++ % 2 === 0 ? "high" : "low" },
          on: { record: ticket },
        },
      })
    ).json()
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
    const body = await (await page.request.get("/api/data")).json()
    return (
      Object.values(body.records["@matomezu/taskboard:ticket-history"] ?? {}) as {
        topic: string
        text: string
        by: { kind: string }
      }[]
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
  const made = await page.request.post("/api/perform", {
    data: { actions: [{ action: "@matomezu/taskboard:project-add", args: { prefix: "T-" }, lang: "ja", now: NOW }] },
  })
  const { result } = (await made.json()) as { result: { project: string; lanes: { id: string }[] } }
  const added = await perform(page, "@matomezu/taskboard:ticket-add", {
    project: result.project,
    name: "ログイン画面を直す",
    lane: result.lanes[0]?.id ?? "",
  })
  const ticket = added.result?.ticket ?? ""
  await showProjectBoard(page.locator(`[data-board="${result.project}"]`))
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

test("カードのタグは、M なら 1 行・L なら 3 行に入るだけ並び、入らない分は「+N」になる", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  const made = await page.request.post("/api/perform", {
    data: { actions: [{ action: "@matomezu/taskboard:project-add", args: { prefix: "T-" }, lang: "ja", now: NOW }] },
  })
  const { result } = (await made.json()) as { result: { project: string; lanes: { id: string }[] } }
  const names = ["調べ物", "見直し", "画面", "サーバー", "急ぎ", "あとで", "相談", "文書"]
  const tags = names.map(name => ({ name, color: "primary", enabled: true, prompt: "" }))
  expect((await perform(page, "@matomezu/taskboard:project-update", { tags }, { record: result.project })).ok).toBe(
    true,
  )
  const added = await perform(page, "@matomezu/taskboard:ticket-add", {
    project: result.project,
    name: "タグの多いチケット",
    lane: result.lanes[0]?.id ?? "",
    tags: names,
  })
  await showProjectBoard(page.locator(`[data-board="${result.project}"]`))
  const card = page.locator(`[data-card="${added.result?.ticket ?? ""}"]`)
  const shown = card.locator("[data-tag]")
  const more = card.locator("[data-more]")
  // M: 1 行に入るだけ。残りは +N で、並べた数と足すと全部
  await expect(more).toBeVisible()
  const inOne = await shown.count()
  expect(inOne).toBeGreaterThan(0)
  await expect(more).toHaveText(`+${names.length - inOne}`)
  // L: 3 行まで並ぶので、M より多く並ぶ
  await perform(page, "@matomezu/taskboard:project-update", { cardSize: "large" }, { record: result.project })
  await expect(card).toHaveAttribute("data-size", "large")
  await expect.poll(() => shown.count()).toBeGreaterThan(inOne)
})

test("本文・履歴の文の、今あるチケットの番号がリンクになり、押すとそのチケットが開く。コードの中・今無い番号はそのまま", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const made = await perform(page, "@matomezu/taskboard:project-add", { prefix: "L-" })
  const project = made.result?.project ?? ""
  const first = (await perform(page, "@matomezu/taskboard:ticket-add", { project, name: "行き先のチケット" })).result
    ?.ticket as string
  const from = (
    await perform(page, "@matomezu/taskboard:ticket-add", {
      project,
      name: "元のチケット",
      body: "続きは L-0001 を見る。`L-0001` はコード。L-0099 は無い。",
    })
  ).result?.ticket as string
  await perform(page, "@matomezu/taskboard:ticket-history-add", {
    ticket: from,
    topic: "@matomezu/taskboard:topic-status",
    text: "L-0001 を調べた",
  })
  await page.goto(open(from))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await expect(screen.getByRole("heading", { name: "元のチケット" })).toBeVisible()
  // 本文は、普通の文字の L-0001 だけがリンク（コードの中と、今無い L-0099 は違う）
  const links = screen.locator("[data-markdown-word-link]")
  await expect(links).toHaveCount(1)
  await expect(links.first()).toHaveText("L-0001")
  await expect(screen.getByText("L-0099")).toBeVisible()
  // 履歴の行の L-0001 もリンク
  await expect(screen.getByRole("button", { name: "L-0001" })).toHaveCount(1)
  // 本文のリンクを押すと、そのチケットが開く
  await links.first().click()
  await expect(screen.getByRole("heading", { name: "行き先のチケット" })).toBeVisible()
  expect(first).not.toBe("")
})

test("番号のリンクで別のチケットへ移ると履歴に積まれ、帯の戻るで前のチケット、もう 1 回で来た所（コントロールセンター）に戻る。URL で直接開いた直後は戻るが押せず、巣箱は一発でコントロールセンターへ戻る", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const made = await perform(page, "@matomezu/taskboard:project-add", { prefix: "B-" })
  const project = made.result?.project ?? ""
  const target = (await perform(page, "@matomezu/taskboard:ticket-add", { project, name: "リンク先" })).result
    ?.ticket as string
  const from = (
    await perform(page, "@matomezu/taskboard:ticket-add", { project, name: "リンク元", body: "先は B-0001 です" })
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
  const made = await perform(page, "@matomezu/taskboard:project-add", { prefix: "W-" })
  const project = made.result?.project ?? ""
  const ticket = (await perform(page, "@matomezu/taskboard:ticket-add", { project, name: "長い履歴のチケット" })).result
    ?.ticket as string
  const long = `${"長い文の続き。".repeat(40)}W-0001 で終わる`
  for (const text of ["短い行", long]) {
    await perform(page, "@matomezu/taskboard:ticket-history-add", {
      ticket,
      topic: "@matomezu/taskboard:topic-status",
      text,
    })
  }
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await expect(screen.getByText("短い行")).toBeVisible()
  // 切れているのは長い行だけなので、「開く」は 1 つ
  const opener = screen.getByRole("button", { name: "開く" })
  await expect(opener).toHaveCount(1)
  await expect(opener).toHaveAttribute("aria-expanded", "false")
  // 長い行（日の li の中の、件の li なので内側の last）。開け閉めで「開く」が替わっても、文で同じ行を指す
  const row = screen.locator("li").filter({ hasText: "長い文の続き。" }).last()
  await expect(row.getByRole("button", { name: "開く" })).toHaveCount(1)
  await expect(row.locator("[title]")).toHaveCount(0)
  const closedHeight = (await row.boundingBox())?.height ?? 0
  // 開くと折り返して高くなり、文末の番号まで見え（リンクのまま）、「閉じる」に替わる
  await opener.click()
  const closer = row.getByRole("button", { name: "閉じる" })
  await expect(closer).toHaveAttribute("aria-expanded", "true")
  await expect.poll(async () => (await row.boundingBox())?.height ?? 0).toBeGreaterThan(closedHeight * 2)
  await expect(row.getByRole("button", { name: "W-0001" })).toBeVisible()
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
  const ai = await participant(page, "たずね")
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
        title: "配置の相談",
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
  const { book, binder } = asked.result as { book: string; binder: string }
  const opened = await aiPerform(page, { action: "@matomezu/base:answer-sheet-open", args: { book, binder } }, ai)
  expect(opened, JSON.stringify(opened)).toMatchObject({ ok: true })

  // 分けて開ける高さの窓
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await screen.getByRole("button", { name: "「配置の相談」 答えています" }).click()
  const side = page.getByRole("region", { name: "クエスチョン" })
  await expect(side.getByText("一覧の列はどちらに？")).toBeVisible()
  await expect(side.getByText("この物の名前は？")).toBeVisible()
  await expect(side.getByText("答えていない").first()).toBeVisible()
  // ［答える］は「開く／分割で開く」を聞き、分割で開くと、チケットスクリーンを残してブックのクエスチョン（最初の問い）を開く
  await side.getByRole("button", { name: "答える" }).click()
  await page.getByRole("menuitem", { name: "分割で開く" }).click()
  await expect(page.getByRole("button", { name: /右/ }).first()).toBeVisible()
  await expect(page.getByRole("region", { name: "チケット" }).first()).toBeVisible()
})

test("チケットのワーカーブックのクエスチョンをサブミットすると、様子の行の右にチケットへのリンクが出て、押すとチケットスクリーンを見せる", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  const ai = await participant(page, "たずね")
  await aiPerform(page, { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: ticket } }, ai)
  const asked = await aiPerform(
    page,
    {
      action: "@matomezu/question:question-ask",
      args: { title: "配置の相談", questions: [{ title: "名前", question: "この物の名前は？" }] },
    },
    ai,
  )
  const { book, binder } = asked.result as { book: string; binder: string }
  const opened = await aiPerform(page, { action: "@matomezu/base:answer-sheet-open", args: { book, binder } }, ai)
  expect(opened, JSON.stringify(opened)).toMatchObject({ ok: true })

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(open(ticket))
  const screen = page.getByRole("region", { name: "チケット" }).first()
  await screen.getByRole("button", { name: "「配置の相談」 答えています" }).click()
  const side = page.getByRole("region", { name: "クエスチョン" })
  await side.getByRole("button", { name: "答える" }).click()
  await page.getByRole("menuitem", { name: "分割で開く" }).click()
  const link = page.getByRole("button", { name: /チケット「T-0001」へ/ })
  await page.getByRole("button", { name: "次へ" }).click()
  await expect(link).toHaveCount(0)
  await page.getByRole("button", { name: "サブミット" }).click()
  await expect(page.getByText("回答済み", { exact: true })).toBeVisible()
  // チケットスクリーンは分けて開いたまま在るので、選ばせずにそれを見せる（開き方は横断検索の当たりと同じ、チケットの開き方）
  await link.click()
  await expect(page.getByRole("menuitem", { name: "分割で開く" })).toHaveCount(0)
  await expect(page.getByRole("region", { name: "チケット" }).first()).toBeVisible()
})

test("クエスチョンの図の「元のページを開く」で「分割で開く」を選ぶと、同じブックのステージを分けて、右に元のページを開く", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  const ai = await participant(page, "たずね")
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
  const asked = await aiPerform(
    page,
    {
      action: "@matomezu/question:question-ask",
      args: {
        title: "配置の相談",
        questions: [
          { title: "一覧の列", question: "どちらに？", scrap: { page: figure, area: { x: 0, y: 0, w: 780, h: 390 } } },
        ],
      },
    },
    ai,
  )
  const { binder } = asked.result as { binder: string }
  await aiPerform(page, { action: "@matomezu/base:answer-sheet-open", args: { book, binder } }, ai)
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
  // 列より広い図は、列の幅に縮めて、切らずに描く（図の比のまま）
  const fig = await page.getByRole("figure", { name: /「画面の配置」から/ }).boundingBox()
  const shown = page.locator('figure [data-scrap="shown"]')
  const box = await shown.boundingBox()
  expect(fig && box && box.width <= fig.width && box.width < 780).toBe(true)
  expect(box && Math.abs(box.width / box.height - 2)).toBeLessThan(0.05)
  await page.getByRole("button", { name: /元のページを開く/ }).click()
  await page.getByRole("menuitem", { name: "分割で開く" }).click()
  // 左のステージにクエスチョンが残り、右のステージに元のページが開く
  await expect(page.getByRole("heading", { name: "一覧の列" })).toBeVisible()
  await expect(page.getByRole("button", { name: "ステージを閉じる" })).toHaveCount(2)
  await expect(page.getByRole("button", { name: "ソースだけ" })).toBeVisible()
})

test("ブックの中で決着したクエスチョンを消すと、そのアンサーシートも常駐の同じ書き込みで消える", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  const { ticket } = await setup(page)
  const ai = await participant(page, "たずね")
  await aiPerform(page, { action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: ticket } }, ai)
  const asked = await aiPerform(
    page,
    {
      action: "@matomezu/question:question-ask",
      args: { title: "配置の相談", questions: [{ title: "名前", question: "この物の名前は？" }] },
    },
    ai,
  )
  const { book, binder } = asked.result as { book: string; binder: string }
  const opened = await aiPerform(page, { action: "@matomezu/base:answer-sheet-open", args: { book, binder } }, ai)
  const sheet = (opened.result as { sheet: string }).sheet
  await perform(page, "@matomezu/base:answer-sheet-settle", { book, outcome: "cancelled" }, { record: sheet })
  expect((await storedRecords(page.request, "@matomezu/base:answer-sheet")).map(s => s.id)).toContain(sheet)
  expect((await perform(page, "@matomezu/base:binder-remove", { binder }, { book })).ok).toBe(true)
  expect((await storedRecords(page.request, "@matomezu/base:answer-sheet")).map(s => s.id)).not.toContain(sheet)
})
