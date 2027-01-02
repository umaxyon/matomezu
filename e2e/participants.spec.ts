// 参加: AI が join で参加を頼むと、参加要求のしおりが出る（郵便箱には出さない）。しおりのダイアログで断る・受け入れるを選べる。
// 受け入れるは、ワークルームの名前・鳥・配色を決めるダイアログを開き、決めるとコントロールセンターの参加者リストに出る。断ると何も残さず、AI の次の呼び出しで断られたと分かる。
// 受け入れのダイアログの［キャンセル］は要求を終え、AI はキャンセルされたと分かる
import { aiAuth, expect, type Page, test } from "./fixtures"
import { joinParticipant, userPerform } from "./helpers/ai"
import { afterFrames } from "./helpers/frames"
import { openMailboxRow } from "./helpers/mail-row"
import { pickFromMenu } from "./helpers/stage-menu"
import { storedParticipantCalls, storedRecords, storedRecordTable } from "./helpers/stored"
import { openFirstBook } from "./helpers/url"

const JOINED = "ワークルームに入れます"
const REQUEST = "AI エージェントから参加要求が届きました"

// sessionId を渡すと、MCP がセッション id を運ぶ AI（フックの無い AI）の join になる。渡さなければ、UserPromptSubmit のフックが参加を伝えるまで準備中
async function join(
  page: Page,
  link: string,
  sessionName = "",
  workroom = "",
  sessionId = "",
  extra: Record<string, string> = {},
) {
  const res = await page.request.post("/api/ai/join", {
    headers: aiAuth(),
    data: {
      ai: "claude",
      model: "opus-5",
      env: "wsl",
      sessionName,
      link,
      sessionId,
      ...(workroom ? { workroom } : {}),
      ...extra,
    },
  })
  return (await res.json()) as { ok: boolean; participant: string; reason?: string }
}

// 参加者の表（要求が届いた順）。入っているワークルームの名前・鳥・配色を workroom・bird・palette に引き、要求中は希望の名前を workroom に置く
async function participants(page: Page) {
  const rooms = await storedRecordTable<{ name: string; bird: string; palette?: string }>(
    page.request,
    "@matomezu/base:workroom",
  )
  const people = await storedRecords<{
    id: string
    state: string
    workroom?: string
    wantedName?: string
    requestedAt: string
  }>(page.request, "@matomezu/base:participant")
  return people
    .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt) || a.id.localeCompare(b.id))
    .map(p => {
      const room = p.workroom === undefined ? undefined : rooms[p.workroom]
      return { ...p, workroom: room?.name ?? p.wantedName, bird: room?.bird, palette: room?.palette }
    })
}

// この参加者の id でエンドポイント(MCP)を呼ぶ（参加が済んでいれば、最後に呼ばれた時刻が進み、受け入れた直後なら参加の知らせが返る）
const call = (page: Page, participant: string) =>
  page.request.get("/api/ai/books", {
    headers: { ...aiAuth(), "X-Matomezu-Participant": participant },
  })

// UserPromptSubmit のフックの代わり。会話の記録から拾った link で、そのセッションに参加者を結び、参加を伝える
const talk = (page: Page, sessionId: string, link: string) =>
  page.request.post("/api/ai/talked", { headers: aiAuth(), data: { sessionId, candidates: [link] } })

// 受け入れたあとに出る、ようこそのダイアログを閉じる。最初のプロジェクトを作る所が出ていれば、完了まで閉じられないので、プロジェクトを足して引っ込める
async function closeWelcome(page: Page) {
  const welcome = page.getByRole("dialog", { name: "ようこそ" })
  await expect(welcome).toBeVisible()
  if (await welcome.getByRole("button", { name: "作る", exact: true }).isVisible())
    await userPerform(page, "@matomezu/taskboard:project-add", { name: "P" })
  await welcome.getByRole("button", { name: "閉じる" }).click()
  await expect(welcome).toHaveCount(0)
}

// 参加要求のしおりを押し、参加要求のダイアログを開く
async function openRequest(page: Page) {
  await page.getByRole("button", { name: REQUEST }).click()
  const dialog = page.getByRole("dialog", { name: REQUEST })
  await expect(dialog).toContainText("opus-5")
  return dialog
}

test("参加要求のダイアログは題と値を列にそろえ、ワークスペースの値は題の次の行に書く", async ({ page }) => {
  await openFirstBook(page)
  await join(page, "e2e-link-cols", "sub4_work", "", "", {
    adeWorkspace: "M-0434 matomezu が組む文の中の id も頭 8 文字に寄せる sub3_work",
  })
  const dialog = await openRequest(page)
  const ddOf = (label: string) => dialog.locator("dt", { hasText: label }).locator("xpath=following-sibling::dd")
  const left = async (label: string) => (await ddOf(label).boundingBox())?.x
  const ai = await left("AI")
  expect(ai).toBeDefined()
  for (const label of ["モデル", "環境", "セッション"]) expect(await left(label)).toBe(ai)
  const title = await dialog.locator("dt", { hasText: "ワークスペース" }).boundingBox()
  const value = await ddOf("ワークスペース").boundingBox()
  expect(value?.y).toBeGreaterThanOrEqual((title?.y ?? 0) + (title?.height ?? 0))
  expect(value?.x).toBe(title?.x)
})

test("参加要求のしおりで受け入れるを押すと、名前・鳥・配色を決めるダイアログが開き、決めるとセンターの参加者リストに鳥と名前が出る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  const made = await join(page, "e2e-link-1", "sub4_work")
  const mail = await openRequest(page)
  await expect(mail.getByRole("button")).toHaveText(["断る", "受け入れる"])
  // 合言葉は画面に出さない
  await expect(mail).not.toContainText("e2e-link-1")
  await mail.getByRole("button", { name: "受け入れる" }).click()

  const dialog = page.getByRole("dialog", { name: JOINED })
  // 名前の初めは元のセッション名。空にすると決められない
  const name = dialog.getByRole("textbox", { name: "ワークルーム名" })
  await expect(name).toHaveValue("sub4_work")
  await name.fill("")
  await expect(dialog.getByRole("button", { name: "受け入れる" })).toBeDisabled()
  await name.fill("ひよこ")
  // 鳥は初め先頭の 1 羽（ツナギドリ）、配色は鳥の元の配色
  await expect(dialog.getByRole("radio", { name: "ツナギドリ", exact: true })).toBeChecked()
  await expect(dialog.getByRole("radio", { name: "ツナギドリ・グリーン" })).toBeChecked()
  await dialog.getByRole("radio", { name: "文鳥", exact: true }).check({ force: true })
  await expect(dialog.getByRole("radio", { name: "文鳥・ホワイト" })).toBeChecked()
  await dialog.getByRole("radio", { name: "チョコミント" }).check({ force: true })
  await dialog.getByRole("button", { name: "受け入れる" }).click()
  await expect(dialog).toHaveCount(0)
  // ようこそのダイアログに、入れたワークルームの名前が出る
  await expect(page.getByRole("dialog", { name: "ようこそ" })).toContainText("「ひよこ」に参加しました")
  await closeWelcome(page)

  // 受け入れた参加者の表に、決めた名前・鳥・配色が入る
  await expect
    .poll(() => participants(page))
    .toMatchObject([
      {
        id: made.participant,
        state: "joined",
        workroom: "ひよこ",
        bird: "@matomezu/base:bird-kind-buncho",
        palette: "@matomezu/base:bird-palette-mint-chocolate",
      },
    ])
  // センターの参加者の一覧に出る（フックが参加を伝えるまでは準備中。鳥も薄くなる）
  await pickFromMenu(page, "コントロールセンター")
  const row = page.getByRole("listitem").filter({ hasText: "ひよこ" })
  await expect(row).toContainText("（準備中）")
  await expect(row.locator("[data-preparing=true]")).toHaveCount(1)
  // 準備中の間は、エンドポイント(MCP)を呼んでも参加者として数えない（知らせも返らない）
  const early = await call(page, made.participant)
  expect(early.headers()["x-matomezu-notice"]).toBeUndefined()
  await expect(row).toContainText("（準備中）")
  // フックが参加を伝えると準備中でなくなり、選ぶとワークルームの枠に model・os・最終アクセスが出る
  await talk(page, "S-e2e-1", "e2e-link-1")
  await expect(row).not.toContainText("準備中")
  await row.getByRole("button", { name: "ひよこ", exact: true }).click()
  const room = page.locator("[data-workroom-panel]")
  await expect(room).toContainText("opus-5")
  await expect(room).toContainText("wsl")
  await expect(room).toContainText("たった今")
})

// 参加要求を受け入れ、ようこそのダイアログを返す
async function accept(page: Page, link: string, sessionName: string, extra: Record<string, string> = {}) {
  await join(page, link, sessionName, "", "", extra)
  const mail = await openRequest(page)
  await mail.getByRole("button", { name: "受け入れる" }).click()
  const dialog = page.getByRole("dialog", { name: JOINED })
  await dialog.getByRole("button", { name: "受け入れる" }).click()
  await expect(dialog).toHaveCount(0)
  return page.getByRole("dialog", { name: "ようこそ" })
}

test("プロジェクトが 1 つも無い間は、ようこそのダイアログにプロジェクト作成ステッパーを出して段の決めるボタンを主ボタンにし、作るとタスクボードに出て、用語集を使う・管理者を知らせる段を経て、完了で［閉じる］が主ボタンになり、次の受け入れでは出さない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  const welcome = await accept(page, "e2e-link-first-project", "sub4_work")
  await expect(welcome).toContainText("matomezu へようこそ")
  const width = () => welcome.evaluate(el => el.getBoundingClientRect().width)
  const firstWidth = await width()
  const make = welcome.getByRole("button", { name: "作る" })
  await expect(make).toBeDisabled()
  // 主ボタンは［作る］で、完了の段まで閉じられない（Esc を続けて押しても、外を押しても）
  await expect(make).toHaveClass(/submit/)
  await expect(welcome.getByRole("button", { name: "閉じる" })).toHaveCount(0)
  const stays = async () => {
    for (let i = 0; i < 3; i++) await page.keyboard.press("Escape")
    await page.mouse.click(5, 5)
    await expect(welcome).toBeVisible()
  }
  await stays()
  // 段の並びとボタンの行の所は、段を進めても動かない
  const places = () =>
    welcome.evaluate(el => {
      const y = (q: string) => Math.round(el.querySelector(q)?.getBoundingClientRect().top ?? -1)
      return [y("ol"), y("h3"), y("section [class*=buttons]")]
    })
  const firstPlaces = await places()
  await expect(welcome).toContainText("番号は A-0001 から")
  await welcome.getByRole("textbox", { name: "プロジェクト名" }).fill("はじめての")
  await make.click()
  await expect(welcome.getByRole("radio", { name: /完成したら本線/ })).toBeChecked()
  expect(await width()).toBe(firstWidth)
  await stays()
  expect(await places()).toEqual(firstPlaces)
  // 段名・見出し・選択肢の文はそれぞれ 1 行
  const lines = welcome.getByText(/^(Git の使い方|チケット毎に)/)
  await expect(lines).toHaveCount(4)
  for (const line of await lines.all()) {
    expect(await line.evaluate(el => el.clientHeight / parseFloat(getComputedStyle(el).fontSize))).toBeLessThan(2)
  }
  await expect(welcome.getByRole("button", { name: /^(ワークフローを見る|キャンセル)$/ })).toHaveCount(0)
  const viewport = page.viewportSize()
  if (viewport) {
    await page.setViewportSize({ width: 320, height: viewport.height })
    expect(await width()).toBeLessThanOrEqual(320)
    expect(await welcome.evaluate(el => el.scrollWidth)).toBe(await welcome.evaluate(el => el.clientWidth))
    // 低い窓でも、決めるボタンまで届く
    await page.setViewportSize({ width: viewport.width, height: 360 })
    const apply = welcome.getByRole("button", { name: "確定", exact: true })
    await apply.scrollIntoViewIfNeeded()
    await expect(apply).toBeInViewport({ ratio: 1 })
    await page.setViewportSize(viewport)
  }
  await welcome.getByRole("button", { name: "確定", exact: true }).click()
  // 用語集の段: ［使う］で用語集を On にして、管理者の段へ
  const use = welcome.getByRole("button", { name: "使う", exact: true })
  await expect(use).toHaveClass(/submit/)
  expect(await width()).toBe(firstWidth)
  expect(await places()).toEqual(firstPlaces)
  await use.click()
  // 管理者の段: 参加で管理者になった事を知らせ、［次へ］で完了の段へ
  await expect(welcome).toContainText("sub4_work が管理者になりました。")
  expect(await width()).toBe(firstWidth)
  await welcome.getByRole("button", { name: "次へ" }).click()
  await expect(welcome).toContainText("準備ができました！")
  await expect(welcome).toContainText("プロジェクト「はじめての」を作りました。")
  await expect(welcome).toContainText("プロジェクト用語集を使います。")
  expect(await width()).toBe(firstWidth)
  await expect(welcome.getByRole("button", { name: "閉じる" })).toHaveClass(/submit/)
  await expect
    .poll(async () =>
      (
        await storedRecords<{ id: string; name: string; prefix: string }>(page.request, "@matomezu/taskboard:project")
      ).map(p => [p.name, p.prefix]),
    )
    .toEqual([["はじめての", "A-"]])
  const [project] = await storedRecords<{ id: string }>(page.request, "@matomezu/taskboard:project")
  await closeWelcome(page)
  await pickFromMenu(page, "コントロールセンター")
  await expect(page.locator(`[data-board="${project?.id}"]`)).toContainText("はじめての")

  const next = await accept(page, "e2e-link-first-project-2", "sub5_work")
  await expect(next).toContainText("「sub5_work」に参加しました")
  await expect(next).not.toContainText("matomezu へようこそ")
  expect(await next.evaluate(el => el.getBoundingClientRect().width)).toBeLessThan(firstWidth)
  await expect(next.getByRole("button", { name: "閉じる" })).toHaveClass(/submit/)
})

test("Git のリポジトリが無いフォルダの AI を受け入れて最初のプロジェクトを作ると、Git の段の初めの選択は「Git を使わない」", async ({
  page,
}) => {
  await openFirstBook(page)
  const welcome = await accept(page, "e2e-link-no-repository", "sub4_work", { repository: "none" })
  await welcome.getByRole("textbox", { name: "プロジェクト名" }).fill("はじめての")
  await welcome.getByRole("button", { name: "作る" }).click()
  await expect(welcome.getByRole("radio", { name: "Git を使わない" })).toBeChecked()
  await welcome.getByRole("button", { name: "確定", exact: true }).click()
  await expect
    .poll(async () =>
      (await storedRecords<{ git?: string }>(page.request, "@matomezu/workflow:workflow")).map(w => w.git),
    )
    .toEqual(["none"])
})

test("セッション id を join で運ぶ AI（フックの無い AI）は、受け入れた直後から準備中でなく、呼ばれると最終アクセスが出る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  const made = await join(page, "e2e-link-20", "codex", "", "S-e2e-20")
  await openRequest(page).then(d => d.getByRole("button", { name: "受け入れる" }).click())
  await page.getByRole("dialog", { name: JOINED }).getByRole("button", { name: "受け入れる" }).click()
  await closeWelcome(page)
  await pickFromMenu(page, "コントロールセンター")
  const row = page.getByRole("listitem").filter({ hasText: "codex" })
  // 1 人目のワーカーは受け入れで管理者になる。管理者の行は、作業が無ければ「（空き）」でなく「（管理中）」
  await expect(row).toContainText("（管理中）")
  await row.getByRole("button", { name: "codex", exact: true }).click()
  const room = page.locator("[data-workroom-panel]")
  await expect(room).toContainText("最終アクセス:なし")
  const told = await call(page, made.participant)
  expect(decodeURIComponent((told.headers()["x-matomezu-notice"] ?? "").replaceAll("+", " "))).toContain(
    "You joined matomezu",
  )
  await expect(room).toContainText("たった今")
})

test("フックが知らせた会話のコンテキストの量は、参加者リストの行のいちばん下に棒と数で出て、上限の 9 割以上で赤になり、全体設定で上限を変えると変わり、読めないと知らされると消える", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await join(page, "e2e-link-30", "context", "", "S-e2e-30")
  await openRequest(page).then(d => d.getByRole("button", { name: "受け入れる" }).click())
  await page.getByRole("dialog", { name: JOINED }).getByRole("button", { name: "受け入れる" }).click()
  await closeWelcome(page)
  await pickFromMenu(page, "コントロールセンター")
  const row = page.getByRole("listitem").filter({ hasText: "context" })
  const bar = row.locator("[data-context-use]")
  await expect(row).toContainText("（管理中）")
  await expect(bar).toHaveCount(0)
  const tell = (contextUse: unknown) =>
    page.request.post("/api/ai/context-use", { headers: aiAuth(), data: { sessionId: "S-e2e-30", contextUse } })
  await tell({ used: 120_400, aiScale: 300_000 })
  await expect(bar).toHaveText("120k")
  await expect(bar).toHaveAttribute("data-near-full", "false")
  const amount = bar.getByText("120k")
  const calm = await amount.evaluate(e => getComputedStyle(e).color)
  await tell({ used: 224_999, aiScale: 250_000 })
  await expect(bar).toHaveText("225k")
  await expect(bar).toHaveAttribute("data-near-full", "false")
  await tell({ used: 225_000, aiScale: 250_000 })
  await expect(bar).toHaveAttribute("data-near-full", "true")
  await tell({ used: 280_000, aiScale: 300_000 })
  await expect(bar).toHaveText("280k")
  await expect(bar).toHaveAttribute("data-near-full", "true")
  expect(await bar.getByText("280k").evaluate(e => getComputedStyle(e).color)).not.toBe(calm)
  // 全体設定で上限を 100 万にすると、同じ量でも赤でなくなる
  await page.getByRole("button", { name: "全体設定" }).click()
  const settings = page.getByRole("dialog", { name: "設定" })
  await settings.getByRole("tab", { name: "ワークルーム", exact: true }).click()
  await settings.getByRole("button", { name: "コンテキストバー上限" }).click()
  await expect(settings.getByText(/どちらも分からなければ 25 万/)).toBeVisible()
  await page.keyboard.press("Escape")
  await settings.getByRole("combobox", { name: "コンテキストバー上限" }).selectOption({ label: "100 万" })
  await page.keyboard.press("Escape")
  await expect(settings).toHaveCount(0)
  await expect(bar).toHaveText("280k")
  await expect(bar).toHaveAttribute("data-near-full", "false")
  await tell("unknown")
  await expect(bar).toHaveCount(0)
})

test("一覧が空のうちは案内とボタンを出し、手順のダイアログは参加要求が届くと閉じてしおりを押せる。保留中の参加要求は一覧に出ない", async ({
  page,
}) => {
  await page.goto("/")
  const empty = page.getByText("AI が参加すると、ここに並びます。")
  await expect(empty).toBeVisible()
  await page.getByRole("button", { name: "AI を参加させる" }).click()
  const guide = page.getByRole("dialog", { name: "AI を参加させる" })
  await expect(guide.getByText("matomezu plugin install", { exact: true })).toBeVisible()
  await guide.getByRole("tab", { name: "Codex" }).click()
  // Windows では「WSL の … は matomezu run codex で開きます」の文の中に出る
  await expect(guide.getByText("matomezu run codex")).toBeVisible()
  await guide.getByRole("tab", { name: "opencode" }).click()
  await expect(guide.getByText("matomezu plugin install", { exact: true })).toBeVisible()
  await expect(guide.getByRole("tab", { name: "Muse Code" })).toHaveCount(0)
  await join(page, "e2e-link-2")
  await expect(guide).toHaveCount(0)
  await expect(empty).toBeVisible()
  await page.getByRole("button", { name: "AI エージェントから参加要求が届きました" }).click()
  await expect(page.getByRole("dialog", { name: "AI エージェントから参加要求が届きました" })).toBeVisible()
})

test("断るを押すとダイアログとしおりが消え、参加者の表から消える。AI は次の呼び出しで断られたと知る（1 度だけ）", async ({
  page,
}) => {
  await openFirstBook(page)
  const made = await join(page, "e2e-link-3")
  const mail = await openRequest(page)
  await mail.getByRole("button", { name: "断る" }).click()
  await expect(mail).toHaveCount(0)
  await expect(page.getByRole("button", { name: REQUEST })).toHaveCount(0)
  await expect.poll(async () => await participants(page)).toEqual([])
  const first = await call(page, made.participant)
  expect(decodeURIComponent(first.headers()["x-matomezu-notice"] ?? "")).toContain("declined")
  const second = await call(page, made.participant)
  expect(second.headers()["x-matomezu-notice"]).toBeUndefined()
})

test("参加要求のしおりは封筒で、郵便箱には出ず、受け入れるとしおりが消える", async ({ page }) => {
  await openFirstBook(page)
  await join(page, "e2e-link-4", "a")
  await expect(page.getByRole("button", { name: REQUEST }).locator("svg")).toBeVisible()
  await openMailboxRow(page)
  const pane = page.getByRole("region", { name: "郵便箱" })
  await expect(pane).toBeVisible()
  await expect(pane.getByRole("listitem")).toHaveCount(0)
  await page.getByRole("button", { name: "郵便箱を閉じる" }).click()
  const mail = await openRequest(page)
  await mail.getByRole("button", { name: "受け入れる" }).click()
  await page.getByRole("dialog", { name: JOINED }).getByRole("button", { name: "受け入れる" }).click()
  await closeWelcome(page)
  await expect(page.getByRole("button", { name: REQUEST })).toHaveCount(0)
})

test("参加要求のダイアログを Esc で閉じても、要求もしおりも残る", async ({ page }) => {
  await openFirstBook(page)
  const made = await join(page, "e2e-link-14")
  const dialog = await openRequest(page)
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole("button", { name: REQUEST })).toBeVisible()
  expect(await participants(page)).toMatchObject([{ id: made.participant, state: "requested" }])
})

test("生きている参加者と同じ名前は、受け入れのダイアログでその場で断る", async ({ page }) => {
  await openFirstBook(page)
  const first = await join(page, "e2e-link-5", "同じ名前", "", "S-e2e-5")
  await openRequest(page).then(d => d.getByRole("button", { name: "受け入れる" }).click())
  await page.getByRole("dialog", { name: JOINED }).getByRole("button", { name: "受け入れる" }).click()
  await closeWelcome(page)
  await expect(page.getByRole("dialog", { name: JOINED })).toHaveCount(0)
  await joinedOnHost(page)
  await call(page, first.participant)
  const second = await join(page, "e2e-link-6", "別のセッション")
  expect(second.participant).not.toBe(first.participant)
  await page.getByRole("button", { name: REQUEST }).last().click()
  await page.getByRole("dialog", { name: REQUEST }).getByRole("button", { name: "受け入れる" }).click()
  const dialog = page.getByRole("dialog", { name: JOINED })
  await dialog.getByRole("textbox", { name: "ワークルーム名" }).fill("同じ名前")
  await expect(dialog).toContainText("この名前は使われています")
  await expect(dialog.getByRole("button", { name: "受け入れる" })).toBeDisabled()
  await dialog.getByRole("textbox", { name: "ワークルーム名" }).fill("別の名前")
  await expect(dialog).not.toContainText("この名前は使われています")
  await expect(dialog.getByRole("button", { name: "受け入れる" })).toBeEnabled()
})

test("受け入れのダイアログのキャンセルは要求を終え、しおりが消え、AI はキャンセルされたと知る。答えを待つ間の頼み直しは断り、キャンセルのあとの頼み直しは新しいしおりになる", async ({
  page,
}) => {
  await openFirstBook(page)
  const made = await join(page, "e2e-link-7", "x")
  expect(await join(page, "e2e-link-7", "x")).toMatchObject({ ok: false, reason: "already-requested" })
  await openRequest(page).then(d => d.getByRole("button", { name: "受け入れる" }).click())
  await page.getByRole("dialog", { name: JOINED }).getByRole("button", { name: "キャンセル" }).click()
  await expect(page.getByRole("button", { name: REQUEST })).toHaveCount(0)
  await expect.poll(async () => await participants(page)).toEqual([])
  const told = await call(page, made.participant)
  expect(decodeURIComponent(told.headers()["x-matomezu-notice"] ?? "")).toContain("cancelled")
  const again = await join(page, "e2e-link-7", "x")
  expect(again.ok).toBe(true)
  expect(again.participant).not.toBe(made.participant)
  await expect(page.getByRole("button", { name: REQUEST })).toHaveCount(1)
})

// 受け入れの画面で名前を決めて、参加者を受け入れる
async function acceptAs(page: Page, name: string) {
  await openRequest(page).then(d => d.getByRole("button", { name: "受け入れる" }).click())
  const dialog = page.getByRole("dialog", { name: JOINED })
  await dialog.getByRole("textbox", { name: "ワークルーム名" }).fill(name)
  await dialog.getByRole("button", { name: "受け入れる" }).click()
  await expect(dialog).toHaveCount(0)
  await closeWelcome(page)
  await joinedOnHost(page)
}

// 受け入れのアクションが、常駐まで届くのを待つ
const joinedOnHost = (page: Page) =>
  expect.poll(async () => (await participants(page)).some(p => p.state === "joined")).toBe(true)

// 最後の（新しい）参加要求のしおりを押し、受け入れるを押して受け入れのダイアログを開く
async function openJoinDialog(page: Page) {
  await page.getByRole("button", { name: REQUEST }).last().click()
  await page.getByRole("dialog", { name: REQUEST }).getByRole("button", { name: "受け入れる" }).click()
  return page.getByRole("dialog", { name: JOINED })
}

test("生きていない参加者のワークルームの名前で頼むと、受け入れのダイアログは引き継ぐが選ばれ、確かめて引き継ぐと新しい持ち主に替わる", async ({
  page,
}) => {
  await openFirstBook(page)
  const old = await join(page, "e2e-link-8", "旧")
  await acceptAs(page, "ひよこ")

  // 呼ばれていない（静か）ので、引き継げる参加者に出る。頼まれた名前の参加者が初めから選ばれている
  const next = await join(page, "e2e-link-9", "新", "ひよこ")
  expect(next).toMatchObject({ ok: true })
  const dialog = await openJoinDialog(page)
  await expect(dialog.getByRole("radio", { name: "引き継ぐ" })).toBeChecked()
  await expect(dialog.locator(`[data-participant="${old.participant}"]`)).toContainText("ひよこ")
  await dialog.getByRole("button", { name: "受け入れる" }).click()
  // 最後に確かめる（引き継ぐ・戻る。名前の入力から決めたのではないので、破棄は出さない）
  await expect(dialog).toContainText("ひよこ を引き継ぎますか")
  await expect(dialog.getByRole("button", { name: "前のを破棄して新しく始める" })).toHaveCount(0)
  await dialog.getByRole("button", { name: "引き継ぐ" }).click()
  await expect(dialog).toHaveCount(0)
  await closeWelcome(page)

  // アクションが常駐に届くまで待つ
  await expect
    .poll(() => participants(page))
    .toMatchObject([{ id: next.participant, state: "joined", workroom: "ひよこ", sessionName: "新" }])
  await pickFromMenu(page, "コントロールセンター")
  await expect(page.getByRole("listitem").filter({ hasText: "ひよこ" })).toHaveCount(1)
})

test("名前が生きていない参加者と同じなら、最後に引き継ぐか前のを破棄して新しく始めるかを選べ、破棄すると選んだ鳥で始まって前の参加者は消える", async ({
  page,
}) => {
  await openFirstBook(page)
  const old = await join(page, "e2e-link-14", "旧")
  await acceptAs(page, "ひよこ")
  const next = await join(page, "e2e-link-15", "新")
  const dialog = await openJoinDialog(page)
  await dialog.getByRole("radio", { name: "新しく始める" }).check()
  await dialog.getByRole("textbox", { name: "ワークルーム名" }).fill("ひよこ")
  await expect(dialog).toContainText("この名前の、引き継げる部屋があります")
  await dialog.getByRole("radio", { name: "文鳥", exact: true }).check({ force: true })
  await dialog.getByRole("button", { name: "受け入れる" }).click()
  await expect(dialog).toContainText("ひよこ を引き継ぎますか。前のを破棄して新しく始めますか")
  await expect(dialog).toContainText("破棄すると、前のワークルームを削除して新しく始めます。元に戻せません。")
  await dialog.getByRole("button", { name: "前のを破棄して新しく始める" }).click()
  await expect(dialog).toHaveCount(0)
  await closeWelcome(page)

  await expect
    .poll(() => participants(page))
    .toMatchObject([
      { id: next.participant, state: "joined", workroom: "ひよこ", bird: "@matomezu/base:bird-kind-buncho" },
    ])
  expect((await participants(page)).some(p => p.id === old.participant)).toBe(false)
})

test("頼まれた名前の参加要求を断ると、元の参加者はそのまま残る", async ({ page }) => {
  await openFirstBook(page)
  const old = await join(page, "e2e-link-10", "旧")
  await acceptAs(page, "ひよこ")
  await join(page, "e2e-link-11", "新", "ひよこ")
  await page.getByRole("button", { name: REQUEST }).last().click()
  await page.getByRole("dialog", { name: REQUEST }).getByRole("button", { name: "断る" }).click()
  await expect
    .poll(() => participants(page))
    .toMatchObject([{ id: old.participant, state: "joined", workroom: "ひよこ" }])
})

test("生きている参加者のワークルームは引き継げない。断られ、要求も残らない", async ({ page }) => {
  await openFirstBook(page)
  const old = await join(page, "e2e-link-12", "旧", "", "S-e2e-12")
  await acceptAs(page, "ひよこ")
  await call(page, old.participant)
  const refused = await join(page, "e2e-link-13", "新", "ひよこ")
  expect(refused).toMatchObject({ ok: false, reason: "workroom-in-use" })
  const table = await participants(page)
  expect(table).toHaveLength(1)
  await expect(page.getByRole("button", { name: REQUEST })).toHaveCount(0)
})

test("列は、呼ばれた時刻と参加の新しい順に並び、列に触れている間は並びが止まって、離れると並び直す", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  const first = await join(page, "e2e-link-order-1", "order-1", "", "S-order-1")
  await acceptAs(page, "あいう")
  const second = await join(page, "e2e-link-order-2", "order-2", "", "S-order-2")
  const dialog = await openJoinDialog(page)
  await dialog.getByRole("textbox", { name: "ワークルーム名" }).fill("かきく")
  await dialog.getByRole("button", { name: "受け入れる" }).click()
  await expect(dialog).toHaveCount(0)
  await closeWelcome(page)
  await expect.poll(async () => (await participants(page)).filter(p => p.state === "joined").length).toBe(2)
  // 1 人目のワーカー（あいう）は受け入れで管理者になり、いつも先頭に出る。並びだけを見るため、管理者を置かない形にする
  const noAdmin = await userPerform(page, "@matomezu/base:admin-set", { workroom: "none" }, { record: "admin" })
  expect(noAdmin).toMatchObject({ ok: true })
  await pickFromMenu(page, "コントロールセンター")
  const names = () => page.locator("[data-workroom]").evaluateAll(els => els.map(e => e.textContent ?? ""))
  const order = async () => (await names()).map(t => (t.includes("あいう") ? "あいう" : "かきく"))
  // 常駐に残った時刻（呼ばれた時刻と参加した時刻の新しいほう）の新しい順。マシンの時計は合わせ直しで後ろへ戻ることがあり、
  // 戻った直後に残った時刻は前の時刻より古くなるので、画面の並びはコメントの並びでなく、この並びと比べる
  const byTimes = async () => {
    const joined = await storedRecordTable<{ joinedAt: string }>(page.request, "@matomezu/base:participant")
    const calls = await storedParticipantCalls(page.request)
    const at = (p: { participant: string }) => {
      const joinedAt = joined[p.participant]!.joinedAt
      const calledAt = calls[p.participant]
      return Math.max(Date.parse(joinedAt), calledAt ? Date.parse(calledAt) : 0)
    }
    return at(first) > at(second) ? ["あいう", "かきく"] : ["かきく", "あいう"]
  }
  const followsTimes = async () => {
    const [shown, recorded] = [await order(), await byTimes()]
    return shown.join() === recorded.join() ? "follows" : `shown ${shown}, by the times ${recorded}`
  }
  const calledOf = async (p: { participant: string }) => (await storedParticipantCalls(page.request))[p.participant]
  // あとから参加したほうが上
  await expect.poll(followsTimes).toBe("follows")
  // 先に参加したほうが呼ばれると、上へ来る
  await call(page, first.participant)
  await expect.poll(() => calledOf(first)).toBeTruthy()
  await expect.poll(followsTimes).toBe("follows")
  // 列に触れている間は、呼ばれても並びが止まる。離れると並び直す
  const top = (await order())[0]!
  await page.locator("[data-workroom]").first().hover()
  await call(page, second.participant)
  await expect.poll(() => calledOf(second)).toBeTruthy()
  // 呼ばれた知らせの後に送った名前の変更が画面に出れば、呼ばれた知らせも画面に届いている
  const rooms = await storedRecordTable<{ name: string }>(page.request, "@matomezu/base:workroom")
  const renamed = Object.entries(rooms).find(([, r]) => r.name === "かきく")![0]
  const rename = await userPerform(page, "@matomezu/base:workroom-update", { name: "かきくけ" }, { record: renamed })
  expect(rename).toMatchObject({ ok: true })
  await expect(page.locator("[data-workroom]").filter({ hasText: "かきくけ" })).toHaveCount(1)
  await afterFrames(page)
  await expect(page.locator("[data-workroom]").first()).toContainText(top)
  await page.mouse.move(0, 0)
  await expect.poll(followsTimes).toBe("follows")
})

test("ワークルームの枠の王冠は、押すと確かめてから管理者を付け替え、管理者の王冠なら確かめてから管理者を置かないようにする", async ({
  page,
}) => {
  await openFirstBook(page)
  await join(page, "e2e-link-crown-1", "crown-1", "", "S-crown-1")
  await acceptAs(page, "あいう")
  await join(page, "e2e-link-crown-2", "crown-2", "", "S-crown-2")
  const dialog = await openJoinDialog(page)
  await dialog.getByRole("textbox", { name: "ワークルーム名" }).fill("かきく")
  await dialog.getByRole("button", { name: "受け入れる" }).click()
  await expect(dialog).toHaveCount(0)
  await closeWelcome(page)
  await expect.poll(async () => (await participants(page)).filter(p => p.state === "joined").length).toBe(2)
  const rooms = await storedRecordTable<{ name: string }>(page.request, "@matomezu/base:workroom")
  const idOf = (name: string) => Object.entries(rooms).find(([, r]) => r.name === name)![0]
  const admin = async () =>
    (await storedRecordTable<{ workroom: string }>(page.request, "@matomezu/base:admin-mark")).admin?.workroom
  // 1 人目のワーカー（あいう）は受け入れで管理者になる
  await expect.poll(admin).toBe(idOf("あいう"))
  await pickFromMenu(page, "コントロールセンター")
  const panel = page.locator("[data-workroom-panel]")
  const crown = panel.getByRole("button", { name: "管理者" })
  await page
    .locator("[data-workroom]", { hasText: "かきく" })
    .getByRole("button", { name: "かきく", exact: true })
    .click()
  // やめるなら何も変わらない
  await crown.click()
  const move = page.getByRole("dialog", { name: "かきく を管理者にしますか（今の管理者: あいう）" })
  await move.getByRole("button", { name: "やめる" }).click()
  await expect(move).toHaveCount(0)
  expect(await admin()).toBe(idOf("あいう"))
  await crown.click()
  await move.getByRole("button", { name: "はい" }).click()
  await expect.poll(admin).toBe(idOf("かきく"))
  await expect(crown).toHaveAttribute("aria-pressed", "true")
  // 管理者の王冠は、管理者を置かないようにする
  await crown.click()
  const none = page.getByRole("dialog", { name: "管理者を置かないようにしますか" })
  await none.getByRole("button", { name: "はい" }).click()
  await expect.poll(admin).toBe("none")
  await expect(crown).toHaveAttribute("aria-pressed", "false")
})

test("参加者リストの鳥を押すと、行を選ばずに鳥の配色を変えるダイアログが開き、配色を選んで OK を押すとワークルームの配色が替わる", async ({
  page,
}) => {
  await openFirstBook(page)
  await join(page, "e2e-link-palette", "palette", "", "S-palette")
  await acceptAs(page, "あいう")
  await pickFromMenu(page, "コントロールセンター")
  const row = page.locator("[data-workroom]", { hasText: "あいう" })
  await row.getByRole("button", { name: "あいう の鳥の配色を変える" }).click()
  const dialog = page.getByRole("dialog", { name: "あいう の鳥の配色" })
  await expect(dialog).toBeVisible()
  await expect(row).toHaveAttribute("data-selected", "false")
  await dialog.getByRole("radio", { name: "ラムネ" }).check({ force: true })
  await expect(dialog.getByText("ラムネ", { exact: true })).toBeVisible()
  await dialog.getByRole("button", { name: "OK" }).click()
  await expect(dialog).toHaveCount(0)
  const palette = async () =>
    Object.values(
      await storedRecordTable<{ name: string; palette?: string }>(page.request, "@matomezu/base:workroom"),
    ).find(r => r.name === "あいう")?.palette
  await expect.poll(palette).toBe("@matomezu/base:bird-palette-ramune")
})

test("起こす通り道の無い AI に知らせが溜まると、鳥の右下に数の丸が出て、乗せると最後の行でも窓の中に吹き出しが出る。AI が呼ぶと渡って消える", async ({
  page,
}) => {
  await openFirstBook(page)
  const sender = await joinParticipant(page, "おくりて")
  const receiver = await joinParticipant(page, "うけて", { aiUi: "desktop" })
  for (const text of ["one", "two", "three"]) {
    const sent = await page.request.post("/api/ai/message", { headers: sender.headers, data: { to: "うけて", text } })
    expect(await sent.json()).toMatchObject({ ok: true })
  }
  await pickFromMenu(page, "コントロールセンター")
  const row = page.locator("[data-workroom]", { hasText: "うけて" })
  const badge = row.getByText("3", { exact: true })
  await badge.hover()
  const tip = page.getByText("AI のアプリに声をかけてください")
  await expect(tip).toBeVisible()
  // 参加者リストの枠に切られず、吹き出しが窓の中に出ている
  const box = await tip.boundingBox()
  const view = page.viewportSize()
  expect(box).not.toBeNull()
  if (box && view) {
    expect(box.y + box.height).toBeLessThanOrEqual(view.height)
    expect(box.x + box.width).toBeLessThanOrEqual(view.width)
  }
  await page.request.get("/api/ai/books", { headers: receiver.headers })
  await expect(badge).toHaveCount(0)
})
